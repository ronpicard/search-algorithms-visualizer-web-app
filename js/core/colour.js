// Perceptually uniform ramps: polynomial fits of matplotlib's viridis (searching
// from the start) and magma (searching from the goal). Input 0..1, output sRGB 0..1.
const VIRIDIS = [[0.2777273272, 0.0054073445, 0.3340998053], [0.105093043, 1.4046135299, 1.3845901627], [-0.3308618287, 0.2148475595, 0.095095163], [-4.634230499, -5.7991009734, -19.3324409563], [6.2282699363, 14.1799333668, 56.690552601], [4.7763849977, -13.7451453777, -65.353032633], [-5.4354558559, 4.6458526122, 26.312435249]];
const MAGMA = [[-0.0021364851, -0.0007496551, -0.0053861279], [0.2516605407, 0.6775232437, 2.4940265993], [8.3537172792, -3.577719515, 0.314467903], [-27.6687330858, 14.264730781, -13.6492132181], [52.1761398123, -27.9436060717, 12.9441694424], [-50.7685253647, 29.0465828213, 4.2341529938], [18.6557050659, -11.4897735200, -5.6019615087]];
const LO = [0.2, 0.36], HI = [0.97, 0.93];

export function ramp(t, side = 0, out = [0, 0, 0]) {
  const c = side ? MAGMA : VIRIDIS, x = LO[side] + (HI[side] - LO[side]) * Math.max(0, Math.min(1, t));
  for (let k = 0; k < 3; k++) {
    let v = c[6][k];
    for (let i = 5; i >= 0; i--) v = v * x + c[i][k];
    out[k] = Math.max(0, Math.min(1, v));
  }
  return out;
}

export const cssRamp = (side) => `linear-gradient(90deg, ${Array.from({ length: 9 }, (_, i) => `rgb(${ramp(i / 8, side).map((v) => Math.round(v * 255))})`).join(', ')})`;
