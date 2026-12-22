/** Local calendar date of `at` (YYYY-MM-DD): the unit of "worked N days" and of "handed in today". */
export function localDayKey(at: number): string {
  const d = new Date(at);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return `${d.getFullYear()}-${m < 10 ? '0' : ''}${m}-${day < 10 ? '0' : ''}${day}`;
}
