// The weather scene's own colours. The sky follows solar time even when the reader locks
// the app to one appearance, so none of these come from the light/dark palette.
//
// Each pair runs from zenith to horizon. `clear` is keyed on how high the Sun stands, with a
// cooler morning and a warmer evening on either side of the horizon; lib/weather/sky-model
// mixes between the keys in OKLab. The foreground stays dark so pale ink reads on it.
export const sky = {
  clear: {
    night: ['#101932', '#43598c'],
    // Six degrees under: the end of civil twilight, the last colour on the horizon.
    civil: { morning: ['#2c3b78', '#b996a6'], evening: ['#2a3672', '#d5846a'] },
    horizon: { morning: ['#5269ac', '#ffcf99'], evening: ['#474b91', '#ffa477'] },
    // Six degrees up: the low sun that still colours the lower sky.
    low: { morning: ['#4379ba', '#ecdfc2'], evening: ['#3f70b6', '#f8d8a6'] },
    day: ['#347bc1', '#b9ebf5'],
  },
  // What a covered sky fades to, by how much light is behind it.
  overcast: {
    night: ['#131a2c', '#39465f'],
    twilight: ['#202b48', '#8292ad'],
    day: ['#506781', '#bdcfdb'],
  },
  thunder: ['#1a2237', '#66758f'],
  ridge: '#385574', shore: '#182e49', spruce: '#0d2036',
  // `ember` is the Sun on the horizon; `night` what the land loses its colour towards.
  sun: '#ffde8a', ember: '#ff9d5c', night: '#050b16', light: '#fffaf0', cloud: '#dae6f3', shadow: '#61799a',
  shade: ['#091a35dd', '#0b203d88', '#0c203e00'],
};

export const weatherInk = {
  light: { wet: '#2069a2', sun: '#ae620b', cloud: '#526882' },
  dark: { wet: '#79c7ff', sun: '#ffcb69', cloud: '#b3c9e6' },
};
