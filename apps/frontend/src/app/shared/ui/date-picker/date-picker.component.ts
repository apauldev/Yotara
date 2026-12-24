import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  inject,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  computed,
  signal,
  viewChild,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  NgZone,
} from '@angular/core';
import { FontAwesomeModule } from '@fortawesome/angular-fontawesome';
import {
  faCalendarDays,
  faChevronLeft,
  faChevronRight,
  faXmark,
} from '@fortawesome/free-solid-svg-icons';
import {
  BrnCalendar,
  BrnCalendarCellButton,
  BrnCalendarGrid,
  BrnCalendarHeader,
  BrnCalendarImports,
} from '@spartan-ng/brain/calendar';
import { provideNativeDateAdapter } from '@spartan-ng/brain/date-time';
import { BrnPopover, BrnPopoverImports } from '@spartan-ng/brain/popover';
import { PickerFocusTrapDirective } from '../picker/picker-focus-trap.directive';
import { pickerShellStyles } from '../picker/picker-shell.styles';
import { parseCalendarDate } from '../../utils/timestamps';

@Component({
  selector: 'app-date-picker',
  standalone: true,
  imports: [
    CommonModule,
    FontAwesomeModule,
    BrnPopoverImports,
    BrnCalendarImports,
    BrnCalendarCellButton,
    BrnCalendarGrid,
    BrnCalendarHeader,
    PickerFocusTrapDirective,
  ],
  providers: [provideNativeDateAdapter()],
  template: `
    <div class="date-picker-shell">
      <button
        #datePickerTrigger
        type="button"
        class="date-picker-trigger picker-trigger"
        [disabled]="disabled"
        [attr.aria-invalid]="invalid ? 'true' : null"
        [attr.aria-describedby]="describedBy || null"
        brnPopoverTrigger
        [brnPopoverTriggerFor]="popover"
      >
        <span class="date-picker-copy picker-copy">
          <span class="date-picker-label picker-label">{{ label }}</span>
          <span class="date-picker-value picker-value">{{ displayValue() }}</span>
        </span>

        <fa-icon [icon]="faCalendarDays"></fa-icon>
      </button>

      <brn-popover
        #popover="brnPopover"
        align="end"
        sideOffset="12"
        class="date-picker-popover"
        [role]="null"
        (stateChanged)="onPopoverStateChanged($event)"
      >
        <ng-template brnPopoverContent>
          <div
            class="date-picker-panel picker-panel"
            role="dialog"
            [attr.aria-label]="dialogLabel"
            appPickerFocusTrap
            brnCalendar
            [date]="selectedDate() ?? undefined"
            [defaultFocusedDate]="selectedDate() ?? today()"
            [disabled]="disabled"
            [min]="minDate() ?? undefined"
            [max]="maxDate() ?? undefined"
            (dateChange)="handleSelection($event)"
          >
            <div class="date-picker-header" brnCalendarHeader>
              <button
                #previousMonthButton
                type="button"
                class="date-picker-nav"
                brnCalendarPreviousButton
                [attr.aria-label]="previousMonthLabel"
              >
                <fa-icon [icon]="faChevronLeft"></fa-icon>
              </button>

              <div class="date-picker-month">{{ monthLabel() }}</div>

              <button
                type="button"
                class="date-picker-nav"
                brnCalendarNextButton
                [attr.aria-label]="nextMonthLabel"
              >
                <fa-icon [icon]="faChevronRight"></fa-icon>
              </button>
            </div>

            <div class="date-picker-weekdays" aria-hidden="true">
              @for (weekday of weekdays; track weekday) {
                <span>{{ weekday }}</span>
              }
            </div>

            <div class="date-picker-grid" brnCalendarGrid>
              @for (day of days(); track day.getTime()) {
                <button
                  type="button"
                  class="date-picker-day"
                  brnCalendarCellButton
                  [date]="day"
                  [attr.aria-label]="formatCalendarDayLabel(day)"
                >
                  {{ day.getDate() }}
                </button>
              }
            </div>

            <div class="date-picker-footer picker-footer">
              <span class="date-picker-help">{{ helpText() }}</span>

              @if (selectedDate()) {
                <button type="button" class="date-picker-clear" (click)="clearDate()">
                  <fa-icon [icon]="faXmark"></fa-icon>
                  Clear
                </button>
              }
            </div>
          </div>
        </ng-template>
      </brn-popover>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [
    pickerShellStyles,
    `
      :host {
        display: block;
      }

      .date-picker-shell {
        width: 100%;
      }

      .date-picker-header {
        display: grid;
        grid-template-columns: 2rem minmax(0, 1fr) 2rem;
        align-items: center;
        gap: 0.5rem;
      }

      .date-picker-month {
        text-align: center;
        font-weight: 800;
        color: var(--on-surface);
      }

      .date-picker-nav,
      .date-picker-clear {
        border: 0;
        background: var(--surface-container-low);
        color: var(--on-surface-muted);
      }

      .date-picker-nav {
        width: 2rem;
        height: 2rem;
        border-radius: 0.7rem;
        display: grid;
        place-items: center;
      }

      .date-picker-nav:focus-visible,
      .date-picker-clear:focus-visible,
      .date-picker-day:focus-visible {
        outline: 2px solid var(--primary-solid);
        outline-offset: 2px;
      }

      @media (width <= 720px) {
        .date-picker-nav {
          width: 2.75rem;
          height: 2.75rem;
        }

        .date-picker-clear {
          min-height: 2.75rem;
          padding: 0 1rem;
        }
      }

      .date-picker-weekdays,
      .date-picker-grid {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
        gap: 0.22rem;
      }

      .date-picker-weekdays span {
        text-align: center;
        font-size: 0.68rem;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--on-surface-subtle);
        padding-bottom: 0.15rem;
      }

      .date-picker-grid {
        gap: 0.2rem;
      }

      .date-picker-day {
        aspect-ratio: 1;
        min-width: 0;
        border: 0;
        border-radius: 0.78rem;
        background: transparent;
        color: var(--on-surface);
        font-weight: 700;
        display: grid;
        place-items: center;
      }

      .date-picker-day[data-outside] {
        color: var(--on-surface-subtle);
        opacity: 0.7;
      }

      .date-picker-day[data-today]:not([data-selected]) {
        box-shadow: inset 0 0 0 1px
          color-mix(in srgb, var(--primary-solid) 35%, var(--outline-variant));
        background: color-mix(in srgb, var(--primary-soft) 58%, transparent);
      }

      .date-picker-day[data-selected] {
        background: var(--primary-gradient);
        color: hsl(var(--primary-foreground));
        box-shadow: inset 0 0 0 1px
          color-mix(in srgb, hsl(var(--primary-foreground)) 18%, transparent);
      }

      .date-picker-day[data-disabled] {
        opacity: 0.35;
      }

      .date-picker-day:not([data-disabled]):hover {
        background: var(--surface-container-high);
      }

      .date-picker-help {
        min-width: 0;
        color: var(--on-surface-muted);
        font-size: 0.82rem;
      }

      .date-picker-clear {
        min-height: 2.75rem;
        border-radius: 0.7rem;
        padding: 0 0.75rem;
        display: inline-flex;
        align-items: center;
        gap: 0.4rem;
        font-size: 0.84rem;
        font-weight: 700;
      }
    `,
  ],
})
export class DatePickerComponent implements OnChanges, OnDestroy, OnInit {
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);

  @Input() value = '';
  @Input() disabled = false;
  @Input() label = 'Due date';
  @Input() min: string | null = null;
  @Input() max: string | null = null;
  @Input() invalid = false;

  protected get dialogLabel(): string {
    return `Choose ${this.label.toLowerCase()}`;
  }
  @Input() describedBy: string | null = null;
  @Output() readonly valueChange = new EventEmitter<string>();

  protected formatCalendarDayLabel(date: Date) {
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
  }

  protected readonly weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  protected readonly faCalendarDays = faCalendarDays;
  protected readonly faChevronLeft = faChevronLeft;
  protected readonly faChevronRight = faChevronRight;
  protected readonly faXmark = faXmark;

  private readonly hostElement = inject(ElementRef<HTMLElement>);
  private readonly popover = viewChild(BrnPopover);
  private readonly popoverOpen = signal(false);

  /**
   * Capture phase on the host runs before brain's trigger directive
   * toggles the popover, and popoverOpen was settled by the previous
   * gesture's stateChanged emission — so this still describes the
   * popover before the click. Skip the scroll when the click will
   * close it, avoiding a page jump on dismiss.
   */
  private readonly onCaptureClick = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const trigger = target.closest('.date-picker-trigger');
    if (!trigger || this.popoverOpen()) return;
    this.scrollTriggerIntoViewIfNeeded(trigger);
  };
  private readonly triggerButton = viewChild<ElementRef<HTMLButtonElement>>('datePickerTrigger');
  private readonly previousMonthButton =
    viewChild<ElementRef<HTMLButtonElement>>('previousMonthButton');
  private readonly calendar = viewChild(BrnCalendar<Date>);
  protected readonly selectedDate = signal<Date | null>(null);
  protected readonly today = signal(startOfDay(new Date()));
  private todayTimer: ReturnType<typeof setTimeout> | null = null;

  readonly previousMonthLabel = 'Go to previous month';
  readonly nextMonthLabel = 'Go to next month';

  protected readonly days = computed(() => this.calendar()?.days() ?? []);
  protected readonly monthLabel = computed(() => {
    const focused = this.calendar()?.focusedDate() ?? this.selectedDate() ?? this.today();
    return new Intl.DateTimeFormat('en-US', {
      month: 'long',
      year: 'numeric',
    }).format(focused);
  });
  protected readonly helpText = computed(() => {
    const date = this.selectedDate();
    return date ? formatCalendarDate(date) : 'Choose a date for the task.';
  });

  private readonly minSignal = signal<string | null>(null);
  private readonly maxSignal = signal<string | null>(null);
  protected readonly minDate = computed(
    () => parseCalendarDate(this.minSignal())?.toJSDate() ?? null,
  );
  protected readonly maxDate = computed(
    () => parseCalendarDate(this.maxSignal())?.toJSDate() ?? null,
  );

  ngOnInit() {
    this.hostElement.nativeElement.addEventListener('click', this.onCaptureClick, {
      capture: true,
    });
    this.scheduleTodayRefresh();
  }

  ngOnDestroy() {
    this.hostElement.nativeElement.removeEventListener('click', this.onCaptureClick, {
      capture: true,
    });
    if (this.todayTimer !== null) {
      clearTimeout(this.todayTimer);
      this.todayTimer = null;
    }
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['value']) {
      this.selectedDate.set(parseCalendarDate(this.value)?.toJSDate() ?? null);
    }
    if (changes['min']) {
      this.minSignal.set(this.min);
    }
    if (changes['max']) {
      this.maxSignal.set(this.max);
    }
  }

  private scheduleTodayRefresh() {
    if (this.todayTimer !== null) {
      clearTimeout(this.todayTimer);
    }

    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const delay = Math.max(1_000, nextMidnight.getTime() - now.getTime());
    this.ngZone.runOutsideAngular(() => {
      this.todayTimer = setTimeout(() => {
        this.todayTimer = null;
        this.ngZone.run(() => {
          this.today.set(startOfDay(new Date()));
          this.cdr.detectChanges();
        });
        this.scheduleTodayRefresh();
      }, delay);
    });
  }

  protected onPopoverStateChanged(state: 'open' | 'closed'): void {
    this.popoverOpen.set(state === 'open');
  }

  /**
   * Brain 1.x disables CDK overlay push, so on short viewports the panel
   * confines itself over the trigger when neither the below- nor
   * above-trigger position fits — and focusing into the panel on open can
   * scroll the container further, tucking the trigger under the sticky
   * header. Scrolling the trigger to the top of its scroll container
   * (clear of the sticky header via scroll-margin-top) makes room below;
   * brain's reposition scroll strategy then keeps the panel clear of the
   * trigger and tap-to-toggle keeps working.
   */
  private scrollTriggerIntoViewIfNeeded(trigger: Element | null | undefined): void {
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    // Panel is ~355px tall at mobile widths (square day cells), plus sideOffset.
    // On short viewports always pin the trigger to the top-margin position:
    // merely having room below is not enough, because focusing into the
    // panel on open can scroll the container and leave the trigger tucked
    // under the sticky header with the panel confined over it.
    const shortViewport = window.innerHeight <= 640;
    if (!shortViewport && window.innerHeight - rect.bottom >= 380) return;
    trigger.scrollIntoView({ block: 'start' });
  }

  /** Opens the calendar popover for external Change buttons. */
  open(): void {
    this.scrollTriggerIntoViewIfNeeded(this.triggerButton()?.nativeElement);
    // Brain 1.x only registers the anchor element when opening via its
    // trigger directive's open()/toggle(). Opening programmatically
    // without setOrigin() leaves attachTo null and the popover falls
    // back to centered global positioning over the trigger.
    this.popover()?.setOrigin(this.triggerButton()?.nativeElement);
    this.popover()?.open();
    queueMicrotask(() => this.previousMonthButton()?.nativeElement.focus({ preventScroll: true }));
  }

  protected displayValue() {
    const date = this.selectedDate();
    return date ? formatCalendarDate(date) : 'Pick a date';
  }

  protected handleSelection(date?: Date) {
    const normalized = date ? toDateInputValue(date) : '';
    this.selectedDate.set(date ? startOfDay(date) : null);
    this.valueChange.emit(normalized);
    this.popover()?.close();
  }

  protected clearDate() {
    this.selectedDate.set(null);
    this.valueChange.emit('');
    this.popover()?.close();
  }
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function toDateInputValue(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatCalendarDate(date: Date) {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}
