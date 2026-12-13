// The sky follows solar time even when the reader locks the app to one appearance.
// Each pair runs from zenith to horizon. The foreground stays dark for white ink.
export const sky = {
  day: ['#347bc1', '#b9ebf5'],
  dawn: ['#5269ac', '#ffcf99'],
  dusk: ['#474b91', '#ffa477'],
  night: ['#101932', '#43598c'],
  grey: ['#506781', '#bdcfdb'],
  storm: ['#202b48', '#8292ad'],
  ridge: '#385574', shore: '#182e49', spruce: '#0d2036',
  sun: '#ffde8a', light: '#fffaf0', cloud: '#dae6f3', shadow: '#61799a',
  shade: ['#091a35dd', '#0b203d88', '#0c203e00'],
};

export const weatherInk = {
  light: { wet: '#2069a2', sun: '#ae620b', cloud: '#526882' },
  dark: { wet: '#79c7ff', sun: '#ffcb69', cloud: '#b3c9e6' },
};
