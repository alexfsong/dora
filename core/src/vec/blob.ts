export function f32Blob(vector: readonly number[] | Float32Array): Uint8Array {
  const arr = vector instanceof Float32Array ? vector : Float32Array.from(vector);
  return new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
}

export function blobToF32(blob: Uint8Array): Float32Array {
  return new Float32Array(blob.buffer, blob.byteOffset, blob.byteLength / 4);
}

export function ensureVecTable(
  db: { exec: (sql: string) => void },
  tableName: string,
  dim: number
): void {
  db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS ${tableName} USING vec0(embedding float[${dim}])`);
}
