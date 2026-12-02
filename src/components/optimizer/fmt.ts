export const money = (n: number | null | undefined) => (n === null || n === undefined ? "price not set" : `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const pct = (n: number) => `${(n * 100).toFixed(1)}%`;
export const trimNum = (n: number, d = 3) => String(parseFloat(n.toFixed(d)));
