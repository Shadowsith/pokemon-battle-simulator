import { Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { DEFAULT_RUN_OPTIONS, type RunOptions } from '../../core/models/run-options.model';

/**
 * The options card shown when a challenge or cup starts (phase B): the four
 * run toggles, two-way bound to the page's `RunOptions` signal.
 */
@Component({
  selector: 'app-run-options',
  standalone: true,
  imports: [TranslatePipe],
  template: `
    <fieldset class="run-options">
      <legend>{{ 'runOptions.title' | translate }}</legend>
      @for (row of rows; track row.key) {
        <label class="option-row">
          <input
            type="checkbox"
            [checked]="value()[row.key]"
            (change)="toggle(row.key, $event)"
          />
          <span class="option-text">
            <span class="option-label">{{ 'runOptions.' + row.key + '.label' | translate }}</span>
            <span class="option-desc">{{ 'runOptions.' + row.key + '.desc' | translate }}</span>
          </span>
        </label>
      }
    </fieldset>
  `,
  styles: `
    .run-options {
      display: flex;
      flex-direction: column;
      gap: 6px;
      margin: 0;
      padding: 10px 12px;
      border: 1px solid var(--ion-color-light-shade, #d7d8da);
      border-radius: 10px;
      background: var(--ion-color-light, #f4f5f8);
    }
    legend {
      padding: 0 6px;
      font-size: 13px;
      font-weight: 600;
      color: var(--app-label);
    }
    .option-row {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      cursor: pointer;
    }
    .option-row input {
      margin-top: 3px;
      accent-color: var(--ion-color-primary, #3880ff);
    }
    .option-text {
      display: flex;
      flex-direction: column;
    }
    .option-label {
      font-size: 0.9rem;
      font-weight: 600;
    }
    .option-desc {
      font-size: 0.75rem;
      opacity: 0.75;
    }
  `,
})
export class RunOptionsComponent {
  readonly value = input.required<RunOptions>();
  readonly valueChange = output<RunOptions>();

  readonly rows: { key: keyof RunOptions }[] = [
    { key: 'refreshHp' },
    { key: 'refreshPp' },
    { key: 'npcItems' },
    { key: 'shop' },
  ];

  toggle(key: keyof RunOptions, ev: Event): void {
    const on = (ev.target as HTMLInputElement).checked;
    this.valueChange.emit({ ...DEFAULT_RUN_OPTIONS, ...this.value(), [key]: on });
  }
}
