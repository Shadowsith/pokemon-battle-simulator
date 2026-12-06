import { Component, computed, inject, input, output } from '@angular/core';
import { AbilityId, speciesAbilities } from '../../core/models/ability.model';
import { GameNameService } from '../../core/services/game-name.service';
import { LanguageService } from '../../core/services/language.service';
import { SearchOption, SearchSelectComponent } from '../search-select/search-select.component';

/**
 * Ability picker: the abilities of one species (slot 1, slot 2, hidden —
 * Gen 8 slots, no event abilities) with their one-line description as hint,
 * e.g. "Bedroher — senkt bei Kampfantritt den Angriff der Gegner". Used by
 * the team builder and the Custom Battle team mode; only rendered when the
 * species has more than one ability (otherwise the slot-1 default applies).
 * A missing value means the species' slot-1 default.
 */
@Component({
  selector: 'app-ability-select',
  standalone: true,
  imports: [SearchSelectComponent],
  template: `
    <app-search-select
      [options]="options()"
      [value]="value() ?? ''"
      [placeholder]="ariaLabel()"
      [wide]="true"
      [hintBelow]="true"
      [attr.aria-label]="ariaLabel()"
      (selected)="selected.emit($any($event))"
    />
  `,
  styleUrl: './ability-select.component.scss',
})
export class AbilitySelectComponent {
  private readonly lang = inject(LanguageService);
  private readonly gn = inject(GameNameService);

  /** The species whose ability slots are offered (its @pkmn/sim id). */
  readonly speciesId = input.required<string>();
  /** Currently chosen ability id; undefined = the slot-1 default. */
  readonly value = input<AbilityId | undefined>(undefined);
  readonly selected = output<AbilityId>();

  readonly ariaLabel = computed(() => {
    this.lang.current();
    return this.lang.t('abilities.label');
  });

  readonly options = computed<readonly SearchOption[]>(() => {
    this.lang.current(); // re-localize when the UI language changes
    return speciesAbilities(this.speciesId()).map((id) => ({
      id,
      label: this.gn.ability(id),
      hint: this.gn.abilityDesc(id),
    }));
  });
}
