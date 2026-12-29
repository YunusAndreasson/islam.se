import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { HeaderHeightContext } from 'expo-router/react-navigation';
import { AccessibilityInfo, Alert, BackHandler, KeyboardAvoidingView, Platform, Pressable, ScrollView, type AlertButton } from 'react-native';

import MoskeRattelse from '@/app/moske-rattelse';
import { MosqueCard } from '@/components/map/MosqueCard';
import { mosqueById } from '@/lib/mosques';
import { REPORT_ENDPOINT, saveReportDraft } from '@/lib/mosques/report';
import { allOfType, oneOfType } from '@/test-utils/rendered';
import { jsonBodyOf } from '@/test-utils/fetch-body';

// A real record from the vendored dataset — using a fixture would let the test pass while
// the screen mis-reads the actual shape (it resolves the mosque through mosqueById).
const MOSQUE_ID = 'alsalam-moske-karlshamn';
const MOSQUE = mosqueById(MOSQUE_ID)!;

const params = jest.mocked(useLocalSearchParams);

/** The screen's latest call to usePreventRemove: whether it holds the close, and what it does
 *  when a close is attempted. */
function closeGuard() {
  const calls = jest.mocked(usePreventRemove).mock.calls;
  const latest = calls[calls.length - 1];
  if (!latest) throw new Error('the correction form never asked to guard its close');
  const [holds, onAttempt] = latest;
  return { holds, onAttempt };
}

function respond(status: number, body: unknown) {
  const fn = jest.fn(async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }));
  (globalThis as { fetch: unknown }).fetch = fn;
  return fn;
}

/** Fill in a valid "wrong address" report. Returns the text the form should send. */
async function fillValidReport(text = 'Rätt adress är Storgatan 9'): Promise<string> {
  await act(async () => {
    await fireEvent.press(screen.getByRole('radio', { name: 'Adressen stämmer inte' }));
  });
  await act(async () => {
    await fireEvent.changeText(screen.getByLabelText('Vad är rätt adress?'), text);
  });
  return text;
}

describe('mosque correction form', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    params.mockReturnValue({ id: MOSQUE_ID });
    respond(200, { ok: true, id: 7 });
  });
  // The form keeps what is typed, also across tests.
  afterEach(async () => {
    await saveReportDraft(MOSQUE_ID, null);
    await saveReportDraft('karlshamn-mosken', null);
  });

  it('names the mosque being corrected so the subject is never in doubt', async () => {
    await render(<MoskeRattelse />);
    expect(screen.getByText(MOSQUE.name)).toBeTruthy();
    expect(screen.getByText('Rapportera fel')).toBeTruthy();
  });

  it('cannot carry a report draft to a different mosque if route params change', async () => {
    const view = await render(<MoskeRattelse />);
    const draft = await fillValidReport();
    expect(screen.getByDisplayValue(draft)).toBeTruthy();

    params.mockReturnValue({ id: 'karlshamn-mosken' });
    await view.rerender(<MoskeRattelse />);
    expect(screen.getByText(mosqueById('karlshamn-mosken')!.name)).toBeTruthy();
    expect(screen.queryByDisplayValue(draft)).toBeNull();
    expect(screen.getByRole('button', { name: 'Skicka rättelse' }).props.accessibilityState.disabled).toBe(true);
  });

  // A stale deep link or a mosque dropped between OTA updates must dead-end quietly.
  // Rendering `undefined.name` would take out the whole modal with a red screen.
  it('shows a quiet message instead of crashing on an unknown mosque', async () => {
    params.mockReturnValue({ id: 'no-such-mosque' });
    await render(<MoskeRattelse />);
    expect(screen.getByText('Moskén kunde inte hittas.')).toBeTruthy();
  });

  // THE POINT OF THE REASON ENUM: the free-text prompt is derived from it. A generic
  // "describe the problem" produces reports that say the address is wrong without ever
  // containing an address — unapplicable, and we cannot go back and ask.
  it('asks a question that matches the chosen reason', async () => {
    await render(<MoskeRattelse />);

    await act(async () => {
      await fireEvent.press(screen.getByRole('radio', { name: 'Adressen stämmer inte' }));
    });
    expect(screen.getByLabelText('Vad är rätt adress?')).toBeTruthy();

    await act(async () => {
      await fireEvent.press(screen.getByRole('radio', { name: 'Namnet stämmer inte' }));
    });
    expect(screen.getByLabelText('Vad är rätt namn?')).toBeTruthy();
  });

  it('keeps Skicka disabled until the report can actually be acted on', async () => {
    await render(<MoskeRattelse />);
    const submit = () => screen.getByRole('button', { name: 'Skicka rättelse' });

    // No reason picked yet — there is nothing to report.
    expect(submit().props.accessibilityState.disabled).toBe(true);

    await act(async () => {
      await fireEvent.press(screen.getByRole('radio', { name: 'Adressen stämmer inte' }));
    });
    // Reason picked, but "the address is wrong" without the right address is unfixable.
    expect(submit().props.accessibilityState.disabled).toBe(true);

    await act(async () => {
      await fireEvent.changeText(screen.getByLabelText('Vad är rätt adress?'), 'Storgatan 9');
    });
    expect(submit().props.accessibilityState.disabled).toBe(false);
  });

  // "Moskén har stängt" is complete on its own: the radio row IS the report. Demanding a
  // sentence there would be busywork with nothing to say.
  it('lets a closure be reported without any text', async () => {
    await render(<MoskeRattelse />);
    await act(async () => {
      await fireEvent.press(screen.getByRole('radio', { name: 'Moskén har stängt' }));
    });
    expect(
      screen.getByRole('button', { name: 'Skicka rättelse' }).props.accessibilityState.disabled,
    ).toBe(false);
  });

  it('prevents the server from truncating a pasted email address', async () => {
    await render(<MoskeRattelse />);
    await fillValidReport();
    const email = screen.getByTestId('mosque-report-email');
    const address = 'a'.repeat(60) + '@' + 'example.'.repeat(17) + 'com';
    expect(address).toHaveLength(200);
    await fireEvent.changeText(email, 'b' + address);
    expect(screen.getByText(/högst 200 tecken/)).toBeTruthy();
    const submit = () => screen.getByRole('button', { name: 'Skicka rättelse' });
    expect(submit().props.accessibilityState.disabled).toBe(true);
    await fireEvent.changeText(email, ` ${address} `);
    expect(submit().props.accessibilityState.disabled).toBe(false);
  });

  it('sends only once when two presses arrive before the disabled state commits', async () => {
    const fetchMock = respond(200, { ok: true, id: 7 });
    await render(<MoskeRattelse />);
    await fillValidReport();
    const submit = allOfType(Pressable).find(
      button => button.props.accessibilityLabel === 'Skicka rättelse',
    )!.props.onPress;
    await act(() => {
      submit();
      submit();
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it('posts the report and confirms it in the app', async () => {
    const fetchMock = respond(200, { ok: true, id: 7 });
    await render(<MoskeRattelse />);
    const text = await fillValidReport();

    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Skicka rättelse' }));
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(REPORT_ENDPOINT);
    const sent = JSON.parse(jsonBodyOf(init));
    expect(sent.mosque_id).toBe(MOSQUE_ID);
    expect(sent.reason).toBe('adress');
    expect(sent.description).toBe(text);

    // The user gets an answer inside the app — the whole reason this is a POST and not a
    // hand-off to the mail client.
    await waitFor(() => expect(screen.getByText('Tack')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Skicka rättelse' })).toBeNull();
  });

  // THE PROMISE THIS GUARDS: The app says "Din plats lämnar aldrig telefonen." MosqueCard
  // holds userCoords for its distance readout and hands the mosque to this screen, so
  // leaking a coordinate into the payload would be an easy accident to make and a hard
  // one to notice.
  it('sends no user location with the report', async () => {
    const fetchMock = respond(200, { ok: true, id: 7 });
    await render(<MoskeRattelse />);
    await fillValidReport();

    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Skicka rättelse' }));
    });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    // Through jsonBodyOf, not String(): this is the assertion that the report carries no
    // location or user identifier, and `String()` of a non-string body is the constant
    // "[object Object]" — which satisfies `.not.toMatch(...)` no matter what was actually
    // sent. A privacy check that cannot fail is worse than none.
    expect(jsonBodyOf(init)).not.toMatch(/latitude|longitude|user_/);
  });

  // A failed submission must never eat what the user wrote: they would have to retype the
  // correction, and most people simply won't.
  it('keeps the typed report intact when the server rejects it', async () => {
    respond(429, { ok: false, error: 'rate_limited' });
    await render(<MoskeRattelse />);
    const text = await fillValidReport();

    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Skicka rättelse' }));
    });

    await waitFor(() => expect(screen.getByText(/senaste timmen/)).toBeTruthy());
    // Still the form, still filled in, and the button is pressable again.
    expect(screen.getByLabelText('Vad är rätt adress?').props.value).toBe(text);
    expect(
      screen.getByRole('button', { name: 'Skicka rättelse' }).props.accessibilityState.disabled,
    ).toBe(false);

    const retry = respond(200, { ok: true, id: 8 });
    await fireEvent.press(screen.getByRole('button', { name: 'Skicka rättelse' }));
    await waitFor(() => expect(retry).toHaveBeenCalledTimes(1));
  });

  it('reports a dead network as something the user can retry', async () => {
    (globalThis as { fetch: unknown }).fetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    await render(<MoskeRattelse />);
    await fillValidReport();

    await act(async () => {
      await fireEvent.press(screen.getByRole('button', { name: 'Skicka rättelse' }));
    });

    await waitFor(() => expect(screen.getByText(/Ingen anslutning/)).toBeTruthy());
  });

  describe('for a reader who does not see the screen change', () => {
    // iOS has no live regions: the failure used to appear above the button without a word.
    it('says on iOS why a report was not sent', async () => {
      const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions').mockImplementation(() => undefined);
      respond(429, { ok: false, error: 'rate_limited' });
      await render(<MoskeRattelse />);
      await fillValidReport();
      await fireEvent.press(screen.getByRole('button', { name: 'Skicka rättelse' }));
      await waitFor(() => expect(say).toHaveBeenCalledWith(expect.stringContaining('senaste timmen'), { queue: true }));
      say.mockRestore();
    });

    // Sending replaces the form, the button the reader stood on included.
    it('moves the reading focus to the thanks', async () => {
      const move = jest.spyOn(AccessibilityInfo, 'sendAccessibilityEvent').mockImplementation(() => undefined);
      await render(<MoskeRattelse />);
      await fillValidReport();
      await fireEvent.press(screen.getByRole('button', { name: 'Skicka rättelse' }));
      expect(await screen.findByRole('header', { name: 'Tack' })).toBeTruthy();
      await waitFor(() => expect(move).toHaveBeenCalledWith(expect.anything(), 'focus'));
      move.mockRestore();
    });
  });

  // The two systems make room for the keyboard in two ways, and each only knows its own.
  it.each(['ios', 'android'] as const)('keeps the field being typed in above the keyboard on %s', async os => {
    const real = Platform.OS;
    Platform.OS = os;
    try {
      await render(<MoskeRattelse />);
      expect(oneOfType(KeyboardAvoidingView, 'keyboard spacer').props.enabled).toBe(os === 'android');
      expect(oneOfType(ScrollView, 'form').props.automaticallyAdjustKeyboardInsets).toBe(true);
      expect(oneOfType(ScrollView, 'form').props.keyboardDismissMode).toBe(os === 'ios' ? 'interactive' : 'on-drag');
    } finally {
      Platform.OS = real;
    }
  });

  it('counts the native header when it makes room for the keyboard', async () => {
    await render(<HeaderHeightContext value={88}><MoskeRattelse /></HeaderHeightContext>);
    expect(oneOfType(KeyboardAvoidingView, 'keyboard spacer').props.keyboardVerticalOffset).toBe(88);
  });

  it('says why the button is dimmed until something is chosen', async () => {
    await render(<MoskeRattelse />);
    expect(screen.getByText('Välj ett alternativ för att kunna skicka.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Moskén har stängt' }));
    expect(screen.queryByText('Välj ett alternativ för att kunna skicka.')).toBeNull();
  });

  it('offers the reader\'s own address in the e-mail field', async () => {
    await render(<MoskeRattelse />);
    expect(screen.getByTestId('mosque-report-email').props).toMatchObject({
      autoComplete: 'email', textContentType: 'emailAddress',
    });
  });

  describe('closing with a report half-written', () => {
    // Android may close an app in the background at any time, and the text was in memory only.
    it('brings the text back after the app was closed, until it is thrown away', async () => {
      const first = await render(<MoskeRattelse />);
      await act(async () => {});
      const text = await fillValidReport();
      await act(async () => {});
      await first.unmount();

      const second = await render(<MoskeRattelse />);
      expect(await screen.findByDisplayValue(text)).toBeTruthy();

      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      await act(async () => { closeGuard().onAttempt?.({ data: { action: { type: 'GO_BACK' } }, repeat: jest.fn() }); });
      const [, , buttons] = alert.mock.calls[0] as [string, unknown, AlertButton[]];
      await act(async () => { buttons.find((b) => b.style === 'destructive')?.onPress?.(); });
      alert.mockRestore();
      await second.unmount();

      await render(<MoskeRattelse />);
      await act(async () => {});
      expect(screen.queryByDisplayValue(text)).toBeNull();
    });

    it('lets an untouched form close freely, even with a reason picked', async () => {
      await render(<MoskeRattelse />);
      expect(closeGuard().holds).toBe(false);
      await fireEvent.press(screen.getByRole('radio', { name: 'Adressen stämmer inte' }));
      // A reason is one tap to redo; a dialog for it would be in the way.
      expect(closeGuard().holds).toBe(false);
    });

    // A cold link can leave no route to pop. Back must trigger the guarded
    // fallback route before the system can move the activity to the background.
    it('guards Android back on a dirty form opened as a cold deep link', async () => {
      const history = jest.mocked(router.canGoBack).mockReturnValue(false);
      const listen = jest.spyOn(BackHandler, 'addEventListener');
      try {
        await render(<MoskeRattelse />);
        expect(listen).not.toHaveBeenCalled();
        await fillValidReport();
        const handler = listen.mock.calls.at(-1)?.[1];
        expect(handler).toBeDefined();
        await act(() => { expect(handler?.({ type: 'hardwareBackPress', timeStamp: 0 })).toBe(true); });
        expect(closeGuard().holds).toBe(true);
        expect(router.replace).toHaveBeenCalledWith('/bonetider');
      } finally {
        listen.mockRestore();
        history.mockReturnValue(true);
      }
    });

    it('asks before throwing typed text away, and closes only on Släng', async () => {
      await render(<MoskeRattelse />);
      await fillValidReport();
      const { holds, onAttempt } = closeGuard();
      // A swipe down must never silently discard a report the reader typed.
      expect(holds).toBe(true);

      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      const repeat = jest.fn();
      await act(async () => {
        onAttempt?.({ data: { action: { type: 'GO_BACK' } }, repeat });
      });
      const [title, , buttons] = alert.mock.calls[0] as [string, unknown, AlertButton[]];
      expect(title).toBe('Släng rättelsen?');

      buttons.find((b) => b.style === 'cancel')?.onPress?.();
      expect(repeat).not.toHaveBeenCalled();
      await act(async () => {
        buttons.find((b) => b.style === 'destructive')?.onPress?.();
      });
      expect(repeat).toHaveBeenCalledTimes(1);
      // …and the guard is down in the same breath, so the close it lets through is not held.
      expect(closeGuard().holds).toBe(false);
      alert.mockRestore();
    });

    // A send can take fifteen seconds on a poor network. Closed meanwhile, one that then
    // failed had no screen left to say so on, and the text was gone.
    it('asks before closing over a report that is still being sent', async () => {
      let answer!: (response: unknown) => void;
      (globalThis as { fetch: unknown }).fetch = jest.fn(() => new Promise(resolve => { answer = resolve; }));
      await render(<MoskeRattelse />);
      await fireEvent.press(screen.getByRole('radio', { name: 'Moskén har stängt' }));
      await fireEvent.press(screen.getByRole('button', { name: 'Skicka rättelse' }));
      await waitFor(() => expect(screen.getByText('Skickar…')).toBeTruthy());

      const { holds, onAttempt } = closeGuard();
      expect(holds).toBe(true);
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      const repeat = jest.fn();
      await act(async () => { onAttempt?.({ data: { action: { type: 'GO_BACK' } }, repeat }); });
      const [title, , buttons] = alert.mock.calls[0] as [string, unknown, AlertButton[]];
      expect(title).toBe('Rättelsen skickas fortfarande');
      expect(buttons.map(b => b.text)).toEqual(['Vänta', 'Stäng ändå']);
      buttons[0]?.onPress?.();
      expect(repeat).not.toHaveBeenCalled();
      await act(async () => { buttons[1]?.onPress?.(); });
      expect(repeat).toHaveBeenCalledTimes(1);
      expect(closeGuard().holds).toBe(false);
      alert.mockRestore();
      await act(async () => { answer({ ok: true, status: 200, json: async () => ({ ok: true, id: 7 }) }); });
    });

    it('does not hold the sheet once the report has been sent', async () => {
      await render(<MoskeRattelse />);
      await fillValidReport();
      await act(async () => {
        await fireEvent.press(screen.getByRole('button', { name: 'Skicka rättelse' }));
      });
      await waitFor(() => expect(screen.getByText('Tack')).toBeTruthy());
      expect(closeGuard().holds).toBe(false);
    });
  });

  // The one screen in the app that sends anything says what it sends. The user should not
  // have to take the privacy claim on trust when the list can just be printed.
  it('spells out what leaves the device, including what does not', async () => {
    await render(<MoskeRattelse />);
    expect(screen.getByText('Det här skickas')).toBeTruthy();
    expect(screen.getByText(/Din plats skickas inte/)).toBeTruthy();
  });
});

describe('MosqueCard report link', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('opens the correction form for the mosque that is showing', async () => {
    await render(
      <MosqueCard
        mosque={MOSQUE}
        userCoords={{ latitude: 59.33, longitude: 18.06 }}
        bottom={0}
        onClose={() => {}}
      />,
    );

    await fireEvent.press(screen.getByLabelText(`Rapportera fel om ${MOSQUE.name}`));

    // The id is what the form resolves the record from — routing without it lands on the
    // "kunde inte hittas" dead end.
    expect(router.navigate).toHaveBeenCalledWith({
      pathname: '/moske-rattelse',
      params: { id: MOSQUE_ID },
    });
  });

  // Directions stays the card's one emphasised action; the report must not grow into a
  // second button competing with it.
  it('keeps Vägbeskrivning as the card’s primary action', async () => {
    await render(
      <MosqueCard
        mosque={MOSQUE}
        userCoords={{ latitude: 59.33, longitude: 18.06 }}
        bottom={0}
        onClose={() => {}}
      />,
    );
    expect(screen.getByLabelText(`Vägbeskrivning till ${MOSQUE.name}`)).toBeTruthy();
  });
});
