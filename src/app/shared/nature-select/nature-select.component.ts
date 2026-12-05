import { Component, computed, inject, input, output } from '@angular/core';
import { NATURE_IDS, NatureId, natureEffect } from '../../core/models/nature.model';
import { LanguageService } from '../../core/services/language.service';
import { SearchOption, SearchSelectComponent } from '../search-select/search-select.component';

/**
 * Nature picker: all 25 natures with their stat hint, e.g. "Hart (+Angr. /
 * −Sp.-Angr.)"; the five neutral ones show "(neutral)". Used by the team
 * builder and the Custom Battle team mode. A missing value means the neutral
 * default (Serious / Ernst).
 */
@Component({
  selector: 'app-nature-select',
  standalone: true,
  imports: [SearchSelectComponent],
  template: `
    <app-search-select
      [options]="options()"
      [value]="value() ?? 'serious'"
      [attr.aria-label]="ariaLabel()"
      (selected)="selected.emit($any($event))"
    />
  `,
  styleUrl: './nature-select.component.scss',
})
export class NatureSelectComponent {
  private readonly lang = inject(LanguageService);

  /** Currently chosen nature id; undefined = the neutral default. */
  readonly value = input<NatureId | undefined>(undefined);
  readonly selected = output<NatureId>();

  readonly ariaLabel = computed(() => {
    this.lang.current();
    return this.lang.t('natures.label');
  });

  readonly options = computed<readonly SearchOption[]>(() => {
    this.lang.current(); // re-localize when the UI language changes
    return NATURE_IDS.map((id) => {
      const { plus, minus } = natureEffect(id);
      const hint =
        plus && minus
          ? `+${this.lang.t(`natures.stat.${plus}`)} / −${this.lang.t(`natures.stat.${minus}`)}`
          : this.lang.t('natures.neutral');
      return { id, label: this.lang.t(`natures.${id}`), hint };
    });
  });
}
