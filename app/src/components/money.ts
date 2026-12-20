/** US dollars. Scoring one job costs a fraction of a cent, so small amounts aren't shown as $0.00. */
export const formatCost = (dollars: number) =>
  dollars > 0 && dollars < 0.01 ? "less than $0.01" : `$${dollars.toFixed(2)}`;
