export function generateTemporaryPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const length = 12;
  // crypto.getRandomValues is a CSPRNG, unlike Math.random() — required here
  // since this seeds a real (if temporary) user password, not just a UI id.
  const randomValues = new Uint32Array(length);
  crypto.getRandomValues(randomValues);

  let result = '';
  for (let i = 0; i < length; i += 1) {
    result += chars[randomValues[i] % chars.length];
  }
  return result;
}
