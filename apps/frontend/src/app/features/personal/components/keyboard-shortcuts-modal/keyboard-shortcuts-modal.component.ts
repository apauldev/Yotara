import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  inject,
} from '@angular/core';
import { buildShortcutSections } from '../../../../core/constants/shortcuts';
import { KeyboardShortcutService } from '../../../../core/services/keyboard-shortcut.service';
import { ModalComponent } from '../../../../shared/ui/modal/modal.component';

@Component({
  selector: 'app-keyboard-shortcuts-modal',
  standalone: true,
  imports: [CommonModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal
      [open]="open"
      title="Keyboard shortcuts"
      size="lg"
      layout="full-height"
      (close)="close.emit()"
    >
      <p modal-subtitle class="shortcuts-subtitle">
        Single-key shortcuts and G-chords work anywhere outside text fields and open dialogs.
      </p>

      <div class="shortcuts-grid">
        @for (section of sections; track section.id) {
          <section class="shortcut-section" [attr.aria-labelledby]="'shortcut-group-' + section.id">
            <h3 [id]="'shortcut-group-' + section.id" class="shortcut-section-title">
              {{ section.title }}
            </h3>
            <dl class="shortcut-list">
              @for (item of section.items; track item.description) {
                <div class="shortcut-row">
                  <dt class="shortcut-desc">{{ item.description }}</dt>
                  <dd class="shortcut-keys">
                    @for (key of item.keys; track $index; let last = $last) {
                      <kbd class="shortcut-kbd">{{ key }}</kbd>
                      @if (!last) {
                        <span class="shortcut-sep">{{ item.separator ?? '·' }}</span>
                      }
                    }
                  </dd>
                </div>
              }
            </dl>
          </section>
        }
      </div>

      <div modal-footer class="shortcuts-footer">
        <p class="shortcuts-note">You can turn keyboard shortcuts on or off anytime in Settings.</p>
        <div class="shortcuts-actions">
          <a
            class="shortcuts-guide-link"
            href="/help/keyboard-shortcuts"
            (click)="openHelpGuide($event)"
            >Open the help guide</a
          >
          <button type="button" class="primary-button" (click)="close.emit()">Done</button>
        </div>
      </div>
    </app-modal>
  `,
  styles: [
    `
      .shortcuts-subtitle {
        margin: 0.35rem 0 0;
        font-size: 0.9rem;
        line-height: 1.45;
        color: var(--on-surface-muted);
      }

      .shortcuts-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 1.5rem 2rem;
      }

      .shortcut-section {
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
      }

      .shortcut-section-title {
        margin: 0;
        font-size: 0.75rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.1em;
        color: var(--on-surface-subtle);
      }

      .shortcut-list {
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
      }

      .shortcut-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        padding: 0.35rem 0;
        border-bottom: 1px solid color-mix(in srgb, var(--outline-variant) 55%, transparent);
      }

      .shortcut-row:last-child {
        border-bottom: 0;
      }

      .shortcut-desc {
        font-size: 0.88rem;
        color: var(--on-surface);
        line-height: 1.35;
      }

      .shortcut-keys {
        margin: 0;
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        flex: 0 0 auto;
        white-space: nowrap;
      }

      .shortcut-kbd {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: 1.5rem;
        height: 1.5rem;
        padding: 0 0.4rem;
        border-radius: 0.38rem;
        background: var(--surface-container-high);
        box-shadow:
          inset 0 0 0 1px var(--outline-variant),
          0 1px 0 var(--outline-variant);
        font-family: inherit;
        font-size: 0.75rem;
        font-weight: 700;
        color: var(--on-surface);
      }

      .shortcut-sep {
        font-size: 0.72rem;
        color: var(--on-surface-subtle);
        padding: 0 0.08rem;
      }

      .shortcuts-footer {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
      }

      .shortcuts-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 0.75rem;
      }

      .shortcuts-guide-link {
        color: var(--primary-solid);
        font-size: 0.85rem;
        font-weight: 700;
        text-decoration: underline;
        text-underline-offset: 3px;
      }

      .shortcuts-guide-link:hover {
        color: var(--on-surface);
      }

      .shortcuts-note {
        margin: 0;
        font-size: 0.82rem;
        color: var(--on-surface-muted);
      }

      .primary-button {
        border: 0;
        border-radius: 0.75rem;
        background: var(--primary-gradient);
        color: hsl(var(--primary-foreground));
        font: inherit;
        font-size: 0.88rem;
        font-weight: 700;
        padding: 0.55rem 1.1rem;
        cursor: pointer;
        transition:
          transform 160ms ease,
          box-shadow 160ms ease;
      }

      .primary-button:hover {
        transform: translateY(-1px);
        box-shadow: 0 4px 12px var(--surface-dim-strong);
      }

      .primary-button:focus-visible {
        outline: 2px solid var(--primary-solid);
        outline-offset: 2px;
      }

      @media (width <= 680px) {
        .shortcuts-grid {
          grid-template-columns: 1fr;
          gap: 1.25rem;
        }

        .shortcuts-footer {
          flex-direction: column;
          align-items: stretch;
        }
      }
    `,
  ],
})
export class KeyboardShortcutsModalComponent {
  private readonly keyboardShortcuts = inject(KeyboardShortcutService);
  private readonly router = inject(Router);

  @Input() open = false;
  @Output() readonly close = new EventEmitter<void>();

  protected readonly sections = buildShortcutSections(this.keyboardShortcuts.isMac);

  protected openHelpGuide(event: Event): void {
    event.preventDefault();
    this.close.emit();
    void this.router.navigate(['/help', 'keyboard-shortcuts']);
  }
}
