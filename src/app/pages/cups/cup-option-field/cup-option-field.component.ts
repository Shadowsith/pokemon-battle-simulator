import { Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { CupOptionDef, CupOptionValue } from '../../../core/cups/cup-options';
import { POKEMON_TYPES, typeColor } from '../../../core/models/pokemon.model';

/**
 * Renders one ruleset-specific option from its schema (toggle, stepper,
 * select or type chips), so a new ruleset never needs page code.
 */
@Component({
  selector: 'app-cup-option-field',
  standalone: true,
  imports: [TranslatePipe],
  templateUrl: './cup-option-field.component.html',
  styleUrl: './cup-option-field.component.scss',
})
export class CupOptionFieldComponent {
  readonly def = input.required<CupOptionDef>();
  readonly value = input.required<CupOptionValue>();
  readonly valueChange = output<CupOptionValue>();

  readonly types = POKEMON_TYPES;
  readonly typeColor = typeColor;

  asNumber(): number {
    return typeof this.value() === 'number' ? (this.value() as number) : 0;
  }

  asList(): string[] {
    return Array.isArray(this.value()) ? (this.value() as string[]) : [];
  }

  step(delta: number): void {
    this.valueChange.emit(this.asNumber() + delta);
  }

  toggleType(t: string, max: number): void {
    const list = this.asList();
    if (list.includes(t)) this.valueChange.emit(list.filter((x) => x !== t));
    else if (list.length < max) this.valueChange.emit([...list, t]);
  }
}
