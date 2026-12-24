/** Less motion: as chosen in the app, or by the switch of the system, which counts at once. */
export class Less {
  private readonly system = typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

  /** `changed`: the system's switch was moved */
  constructor(
    /** the choice in the app */
    public chosen: boolean,
    private readonly changed: () => void
  ) {
    this.system?.addEventListener('change', changed);
  }
  get on(): boolean {
    return this.chosen || this.system?.matches === true;
  }
  destroy(): void {
    this.system?.removeEventListener('change', this.changed);
  }
}
