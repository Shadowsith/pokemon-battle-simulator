import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonButton, IonContent, IonFab, IonFabButton, IonIcon, IonInput, IonRange } from '@ionic/angular/standalone';
import { TranslatePipe } from '@ngx-translate/core';
import '../../shared/icons';
import {
  BUTTON_COLOR_SWATCH,
  ButtonColor,
} from '../../core/models/button-color.model';
import { Language } from '../../core/models/language.model';
import { MusicSource, isFreeMusicSource } from '../../core/models/music-source.model';
import { TRAINER_AVATARS } from '../../core/models/trainer.model';
import { guestOnlineName, isValidOnlineName } from '../../core/multiplayer/online-name';
import { ButtonColorService } from '../../core/services/button-color.service';
import { LanguageService } from '../../core/services/language.service';
import { SettingsService } from '../../core/services/settings.service';
import { ThemeService } from '../../core/services/theme.service';
import { Theme } from '../../core/models/theme.model';
import { TrainerImageDirective } from '../../shared/trainer-image/trainer-image.directive';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [
    TrainerImageDirective,
    IonContent,
    IonRange,
    IonInput,
    IonButton,
    IonIcon,
    IonFab,
    IonFabButton,
    RouterLink,
    TranslatePipe,
  ],
  templateUrl: './settings.page.html',
  styleUrl: './settings.page.scss',
})
export class SettingsPage {
  private readonly settings = inject(SettingsService);
  private readonly language = inject(LanguageService);
  private readonly theme = inject(ThemeService);
  private readonly buttonColor = inject(ButtonColorService);

  /** Scroll distance (px) after which the "back to top" button appears. */
  private static readonly SCROLL_TOP_THRESHOLD = 300;

  private readonly content = viewChild.required(IonContent);

  /** Whether the "back to top" fab is shown (the page has been scrolled down). */
  readonly showScrollTop = signal(false);

  onScroll(ev: CustomEvent<{ scrollTop: number }>): void {
    this.showScrollTop.set(ev.detail.scrollTop > SettingsPage.SCROLL_TOP_THRESHOLD);
  }

  scrollToTop(): void {
    void this.content().scrollToTop(400);
  }

  readonly languages = this.language.languages;
  readonly currentLanguage = this.language.current;

  languageName(lang: Language): string {
    return this.language.t(`languageName.${lang}`);
  }

  setLanguage(lang: Language): void {
    this.language.setLanguage(lang);
  }

  readonly themes = this.theme.themes;
  readonly currentTheme = this.theme.current;

  themeName(theme: Theme): string {
    return this.language.t(`settings.themeName.${theme}`);
  }

  setTheme(theme: Theme): void {
    this.theme.setTheme(theme);
  }

  readonly buttonColors = this.buttonColor.colors;
  readonly currentButtonColor = this.buttonColor.current;
  readonly buttonColorSwatch = (color: ButtonColor): string => BUTTON_COLOR_SWATCH[color];

  buttonColorName(color: ButtonColor): string {
    return this.language.t(`settings.buttonColorName.${color}`);
  }

  setButtonColor(color: ButtonColor): void {
    this.buttonColor.setColor(color);
  }

  readonly avatars = TRAINER_AVATARS;
  readonly selected = this.settings.trainerAvatar;

  readonly trainerArtwork = this.settings.trainerArtwork;

  setTrainerArtwork(value: boolean): void {
    this.settings.setTrainerArtwork(value);
  }

  readonly volume = this.settings.volume;
  readonly volumePct = computed(() => Math.round(this.settings.volume() * 100));
  readonly musicVolume = this.settings.musicVolume;
  readonly musicVolumePct = computed(() => Math.round(this.settings.musicVolume() * 100));
  readonly volumePin = (value: number): string => `${Math.round(value)}%`;

  readonly musicSource = this.settings.musicSource;
  readonly freeMusicSources: readonly MusicSource[] = ['free-midi', 'free-ai'];
  readonly freeMusicActive = computed(() => isFreeMusicSource(this.musicSource()));

  musicSourceName(source: MusicSource): string {
    return this.language.t(`settings.musicSourceName.${source}`);
  }

  selectOriginalMusic(): void {
    this.settings.setMusicSource('original');
  }

  selectFreeMusic(): void {
    const current = this.musicSource();
    this.settings.setMusicSource(isFreeMusicSource(current) ? current : 'free-midi');
  }

  setMusicSource(source: MusicSource): void {
    this.settings.setMusicSource(source);
  }

  readonly allowLegendaries = this.settings.allowLegendaries;
  readonly allowDoubleBattles = this.settings.allowDoubleBattles;
  readonly showIntro = this.settings.showIntro;

  choose(id: string): void {
    this.settings.setTrainerAvatar(id);
  }

  /** The online name field: '' (play under the avatar's name) or a valid name. */
  readonly onlineNameDraft = signal(this.settings.onlineName());
  readonly onlineNameValid = computed(() => {
    const name = this.onlineNameDraft().trim();
    return name === '' || isValidOnlineName(name);
  });
  /** The name used online while the field is empty. */
  readonly onlineNameFallback = computed(() => guestOnlineName(this.settings.trainerAvatar()));

  onOnlineName(ev: Event): void {
    this.onlineNameDraft.set((ev as CustomEvent<{ value?: string | null }>).detail.value ?? '');
    if (this.onlineNameValid()) this.settings.setOnlineName(this.onlineNameDraft());
  }

  onVolume(ev: Event): void {
    const v = this.rangeValue(ev);
    if (v !== null) this.settings.setVolume(v / 100);
  }

  onMusicVolume(ev: Event): void {
    const v = this.rangeValue(ev);
    if (v !== null) this.settings.setMusicVolume(v / 100);
  }

  onAllowLegendaries(ev: Event): void {
    this.settings.setAllowLegendaries((ev.target as HTMLInputElement).checked);
  }

  onAllowDoubleBattles(ev: Event): void {
    this.settings.setAllowDoubleBattles((ev.target as HTMLInputElement).checked);
  }

  onShowIntro(ev: Event): void {
    this.settings.setShowIntro((ev.target as HTMLInputElement).checked);
  }

  private rangeValue(ev: Event): number | null {
    const value = (ev as CustomEvent<{ value: number | { lower: number; upper: number } }>).detail
      .value;
    return typeof value === 'number' ? value : null;
  }
}
