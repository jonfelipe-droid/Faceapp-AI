/** Utilidades de matriz 3x3/4x4 (coluna-maior, convenção OpenGL/MediaPipe). */

export type Mat3 = [number, number, number, number, number, number, number, number, number];

/** Extrai a rotação 3x3 (linha-maior) de uma matriz 4x4 coluna-maior, removendo escala. */
export function rotationFromMat4(m: ArrayLike<number>): Mat3 {
  // colunas da parte 3x3
  const c0 = [m[0], m[1], m[2]];
  const c1 = [m[4], m[5], m[6]];
  const c2 = [m[8], m[9], m[10]];
  const n0 = Math.hypot(c0[0], c0[1], c0[2]) || 1;
  const n1 = Math.hypot(c1[0], c1[1], c1[2]) || 1;
  const n2 = Math.hypot(c2[0], c2[1], c2[2]) || 1;
  // linha-maior: R[r][c]
  return [
    c0[0] / n0, c1[0] / n1, c2[0] / n2,
    c0[1] / n0, c1[1] / n1, c2[1] / n2,
    c0[2] / n0, c1[2] / n1, c2[2] / n2,
  ];
}

export function mat3MulVec(R: Mat3, v: [number, number, number]): [number, number, number] {
  return [
    R[0] * v[0] + R[1] * v[1] + R[2] * v[2],
    R[3] * v[0] + R[4] * v[1] + R[5] * v[2],
    R[6] * v[0] + R[7] * v[1] + R[8] * v[2],
  ];
}

export function mat3Transpose(R: Mat3): Mat3 {
  return [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]];
}

export function mat3Mul(A: Mat3, B: Mat3): Mat3 {
  const r = new Array(9).fill(0) as Mat3;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) r[i * 3 + j] += A[i * 3 + k] * B[k * 3 + j];
  return r;
}

/** Rotação a partir de ângulos (graus): R = Ry(yaw) · Rx(pitch) · Rz(roll). */
export function rotationFromEuler(yawDeg: number, pitchDeg: number, rollDeg: number): Mat3 {
  const y = (yawDeg * Math.PI) / 180;
  const p = (pitchDeg * Math.PI) / 180;
  const r = (rollDeg * Math.PI) / 180;
  const Ry: Mat3 = [Math.cos(y), 0, Math.sin(y), 0, 1, 0, -Math.sin(y), 0, Math.cos(y)];
  const Rx: Mat3 = [1, 0, 0, 0, Math.cos(p), -Math.sin(p), 0, Math.sin(p), Math.cos(p)];
  const Rz: Mat3 = [Math.cos(r), -Math.sin(r), 0, Math.sin(r), Math.cos(r), 0, 0, 0, 1];
  return mat3Mul(mat3Mul(Ry, Rx), Rz);
}

/** Decomposição inversa de rotationFromEuler (R = Ry·Rx·Rz). Retorna graus. */
export function eulerFromRotation(R: Mat3): { yaw: number; pitch: number; roll: number } {
  // R[1][2] = -sin(p)
  const sp = Math.max(-1, Math.min(1, -R[5]));
  const pitch = Math.asin(sp);
  let yaw: number, roll: number;
  if (Math.abs(sp) < 0.9999) {
    yaw = Math.atan2(R[2], R[8]);
    roll = Math.atan2(R[3], R[4]);
  } else {
    yaw = Math.atan2(-R[6], R[0]);
    roll = 0;
  }
  const d = 180 / Math.PI;
  return { yaw: yaw * d, pitch: pitch * d, roll: roll * d };
}
