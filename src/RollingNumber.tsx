// Keep the formatted value in one text node, including its sign and decimals.
export function RollingNumber({ children }: { children: string }) {
  return /\d/.test(children) ? (
    <span className="number-roll">{children}</span>
  ) : (
    children
  );
}
