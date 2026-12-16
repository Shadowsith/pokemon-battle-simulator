import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { BattleLogEntry, logRounds } from '../../../core/battle/engine/battle-log-book';
import { FocusNavService } from '../../../core/services/focus-nav.service';
import { LogTextService } from '../../../core/services/log-text.service';
import { InputEvent } from '../../../core/input/ui-action';

/** One round of the dialog, its lines already rendered in the viewer's language. */
interface RoundView {
  readonly turn: number;
  readonly lines: readonly string[];
}

/** How far one pad / arrow-key step scrolls the list (px). */
const SCROLL_STEP = 64;

/**
 * The battle's event log as a dialog: every line the battle wrote so far,
 * grouped by round, newest at the bottom (scrolled there on open). While it is
 * open it takes all pad input: up / down scroll, back or confirm close it.
 */
@Component({
  selector: 'app-battle-log-dialog',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './battle-log-dialog.component.html',
  styleUrl: './battle-log-dialog.component.scss',
})
export class BattleLogDialogComponent implements AfterViewInit, OnDestroy {
  private readonly logTexts = inject(LogTextService);
  private readonly nav = inject(FocusNavService);

  /** The recorded lines, oldest first. */
  readonly entries = input.required<readonly BattleLogEntry[]>();
  /** The dialog wants to close. */
  readonly closed = output<void>();

  private readonly list = viewChild<ElementRef<HTMLElement>>('list');

  readonly rounds = computed<RoundView[]>(() =>
    logRounds(this.entries()).map((r) => ({
      turn: r.turn,
      lines: r.lines.map((line) => this.logTexts.render(line)),
    })),
  );

  private readonly unregister = this.nav.register({ onAction: (ev) => this.onAction(ev) });
  /** True while the list shows its end, so new lines keep it there. */
  private atEnd = true;

  constructor() {
    // A line written while the dialog is open: follow it if the end was in view.
    effect(() => {
      this.rounds();
      if (this.atEnd) setTimeout(() => this.scrollToEnd());
    });
  }

  ngAfterViewInit(): void {
    this.scrollToEnd();
  }

  ngOnDestroy(): void {
    this.unregister();
  }

  close(): void {
    this.closed.emit();
  }

  /** Shows the newest lines. */
  scrollToEnd(): void {
    const el = this.list()?.nativeElement;
    if (el) el.scrollTop = el.scrollHeight;
  }

  /** Remembers whether the player scrolled away from the newest lines. */
  onScroll(): void {
    const el = this.list()?.nativeElement;
    if (el) this.atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  }

  /** Modal: every pad / keyboard input stops here. */
  private onAction(ev: InputEvent): boolean {
    if (ev.kind === 'release') return true;
    const el = this.list()?.nativeElement;
    switch (ev.action) {
      case 'up':
        el?.scrollBy({ top: -SCROLL_STEP });
        break;
      case 'down':
        el?.scrollBy({ top: SCROLL_STEP });
        break;
      case 'back':
      case 'confirm':
        if (ev.kind === 'press') this.close();
        break;
    }
    return true;
  }
}
