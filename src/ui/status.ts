/**
 * The status screen (M16: index.html #status, src/style.css). At startup it is the loading and error screen; during an
 * in-page scene switch it is the cover (decision "Scene switch"): it fades in over the running game as a plain screen,
 * shows its loading card only when the build takes longer, and fades out on the new scene.
 */
export class StatusScreen {
  /** Counts covers, so a fade-out that a new cover has overtaken does not hide it. */
  private turn = 0;

  constructor(private readonly root: HTMLElement) {}

  hide(): void {
    this.root.hidden = true;
  }

  /** Turns the screen into the error screen. The message goes in as text, never as HTML. */
  error(title: string, message: string): void {
    this.root.classList.add("card", "error");
    this.root.setAttribute("role", "alert");
    this.write("Error", title, message || "Unknown error.");
  }

  /** Fades the screen in over the game; resolves once it hides everything. `card` = with the loading card from the start. */
  async cover(card: boolean): Promise<void> {
    this.turn++;
    const r = this.root;
    if (r.hidden) r.classList.remove("on"); // else it is still fading out: it turns round from there
    r.classList.remove("error");
    r.classList.add("cover");
    r.classList.toggle("card", card);
    r.setAttribute("role", "status");
    this.write("HackNSlash", "Loading", null);
    r.hidden = false;
    await this.fade(true);
  }

  /** The switch takes longer than expected: the loading card on the cover. */
  card(): void {
    this.root.classList.add("card");
  }

  /** Fades the cover out on whatever is drawn now. */
  async reveal(): Promise<void> {
    const turn = this.turn;
    await this.fade(false);
    if (turn === this.turn) this.root.hidden = true;
  }

  private async fade(on: boolean): Promise<void> {
    const r = this.root;
    void r.offsetWidth; // the transition starts from the state set just before
    r.classList.toggle("on", on);
    // a fade turned round half-way rejects its `finished`: the one that replaced it is awaited by its own caller
    await Promise.all(r.getAnimations().map((a) => a.finished.catch(() => undefined)));
  }

  private write(kicker: string, title: string, message: string | null): void {
    const set = (sel: string, text: string): void => {
      const e = this.root.querySelector(sel);
      if (e) e.textContent = text;
    };
    set(".kicker", kicker);
    set(".title", title);
    set(".msg", message ?? "");
    const msg = this.root.querySelector<HTMLElement>(".msg");
    if (msg) msg.hidden = message === null;
  }
}

/** Resolves after the browser has painted a frame with the page as it is now (a long build freezes the page right after). */
export function painted(): Promise<void> {
  return new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
}
