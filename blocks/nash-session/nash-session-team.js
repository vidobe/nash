/*
 * Opportunity Team drawer/modal for Nash.
 *
 * Creators (and admins) can add/remove Okta-verified @adobe.com colleagues with
 * a role (AE, SC, Specialist, Reviewer). Added colleagues can view the dossier
 * and share it, while Fluffy editing remains creator-only.
 */

import { canEdit, currentEmail } from '../../scripts/nash-perms.js';
import {
  TEAM_ROLES, formatMemberName, getKnownOktaUsers, getTeamFor, isAdobeEmail,
  loadTeamState, opportunityTeamKey, saveTeamFor,
} from '../../scripts/nash-team.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function initialsFromName(name, email) {
  const src = String(name || '').trim();
  if (src && src.includes(' ')) {
    const parts = src.split(/\s+/).filter(Boolean);
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  const local = String(email || src).split('@')[0] || '';
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (local.slice(0, 2) || '?').toUpperCase();
}

export function teamMemberCount(assessment) {
  const slug = opportunityTeamKey(assessment);
  const { members } = getTeamFor(slug, assessment?.user || '');
  return members.length;
}

function resolvedFallbackOwner(assessment) {
  const recorded = String(assessment?.user || '').trim().toLowerCase();
  if (recorded) return recorded;
  return !assessment?.published && !assessment?.path ? (currentEmail() || '') : '';
}

export function renderTeamHeaderHtml(assessment) {
  const slug = opportunityTeamKey(assessment);
  const fallbackOwner = resolvedFallbackOwner(assessment);
  const team = getTeamFor(slug, fallbackOwner);
  const owner = team.owner || fallbackOwner;
  const editable = canEdit(owner);

  const people = [];
  if (owner) {
    people.push({
      email: owner,
      name: formatMemberName(owner),
      role: 'Owner',
      isOwner: true,
    });
  }
  team.members.forEach((m) => {
    people.push({
      email: m.email,
      name: formatMemberName(m.email),
      role: m.role,
      isOwner: false,
    });
  });

  const visible = people.slice(0, 3);
  const overflow = Math.max(0, people.length - visible.length);
  const manageAction = editable ? 'Manage team' : 'View team';
  let tooltip = editable ? 'Add colleagues' : 'View team';
  if (people.length) {
    tooltip = `${people.map((p) => `${p.name} (${p.role})`).join(', ')} — ${manageAction}`;
  }
  let triggerLabel = 'View only';
  if (editable) triggerLabel = team.members.length ? 'Team' : '+ Team';

  const avatars = visible.map((p) => `<span class="nash-team-stack__avatar${p.isOwner ? ' is-owner' : ''}">${escapeHtml(initialsFromName(p.name, p.email))}</span>`).join('');
  const extra = overflow ? `<span class="nash-team-stack__avatar is-more">+${overflow}</span>` : '';

  return `<button type="button" class="nash-team-trigger" data-ed-team title="${escapeHtml(tooltip)}" aria-label="${escapeHtml(tooltip)}">
    <span class="nash-team-stack" aria-hidden="true">${avatars}${extra}</span>
    <span class="nash-team-trigger__label">${triggerLabel}</span>
  </button>`;
}

export function openTeamModal(assessment, { onCopyLink, onChange } = {}) {
  const existing = document.querySelector('.nash-team-backdrop');
  if (existing) existing.remove();

  const slug = opportunityTeamKey(assessment);
  const title = assessment?.opportunity || assessment?.company || 'Opportunity';
  const fallbackOwner = resolvedFallbackOwner(assessment);

  const backdrop = document.createElement('div');
  backdrop.className = 'nash-team-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', `Team for ${title}`);

  let statusMsg = '';
  let statusKind = '';
  let pendingSync = 0;

  let onKey;
  const close = () => {
    document.removeEventListener('keydown', onKey);
    backdrop.remove();
  };

  onKey = (event) => {
    if (event.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);

  const setStatus = (msg, kind = 'ok') => {
    statusMsg = msg;
    statusKind = kind;
    const el = backdrop.querySelector('.nash-team-status');
    if (el) {
      el.textContent = msg;
      el.className = `nash-team-status nash-team-status--${kind}`;
      el.hidden = !msg;
    }
  };

  const render = ({ preserveInput = false } = {}) => {
    const prevInput = preserveInput ? backdrop.querySelector('.nash-team-input') : null;
    const savedEmail = prevInput ? prevInput.value : '';
    const wasFocused = prevInput && document.activeElement === prevInput;
    const savedRole = backdrop.querySelector('.nash-team-select')?.value || '';

    const team = getTeamFor(slug, fallbackOwner);
    const owner = team.owner || fallbackOwner;
    const ownerName = owner ? formatMemberName(owner) : '';
    const editable = canEdit(owner);
    const directory = getKnownOktaUsers();
    const knownSet = new Set(directory.map((u) => u.email.toLowerCase()));
    const takenSet = new Set([
      ...(owner ? [owner.toLowerCase()] : []),
      ...team.members.map((m) => m.email.toLowerCase()),
    ]);
    const suggestions = directory.filter((u) => !takenSet.has(u.email.toLowerCase()));

    backdrop.innerHTML = `
      <div class="nash-team-modal">
        <div class="nash-team-modal__head">
          <div>
            <div class="nash-team-modal__kicker">OPPORTUNITY TEAM · OKTA</div>
            <h2 class="nash-team-modal__title">${escapeHtml(title)}</h2>
          </div>
          <button type="button" class="nash-team-modal__close" aria-label="Close">&times;</button>
        </div>

        <p class="nash-team-modal__intro">
          ${editable
    ? 'Add Adobe colleagues (@adobe.com) to share this dossier. Added teammates can view and share; only you can use Fluffy to adjust content.'
    : 'You have view & share access to this dossier. Only the creator can manage the team or use Fluffy to adjust content.'}
        </p>

        <div class="nash-team-list">
          ${owner ? `<div class="nash-team-row nash-team-row--owner">
            <span class="nash-team-avatar">${escapeHtml(initialsFromName(ownerName, owner))}</span>
            <div class="nash-team-row__info">
              <strong>${escapeHtml(ownerName || owner)}</strong>
              <span>${escapeHtml(owner)} · Creator · Full access + Fluffy</span>
            </div>
            <span class="nash-team-role nash-team-role--owner">Owner</span>
          </div>` : `<div class="nash-team-row nash-team-row--owner">
            <span class="nash-team-avatar">?</span>
            <div class="nash-team-row__info">
              <strong>Creator not recorded</strong>
              <span>Legacy assessment — admins can still manage this team</span>
            </div>
          </div>`}

          ${team.members.length ? team.members.map((m) => {
    const active = knownSet.has(m.email.toLowerCase());
    const memberName = formatMemberName(m.email);
    const roleControl = editable
      ? `<select class="nash-team-role-select" data-role-email="${escapeHtml(m.email)}" aria-label="Role for ${escapeHtml(memberName)}">
          ${TEAM_ROLES.map((r) => `<option value="${escapeHtml(r)}"${r === m.role ? ' selected' : ''}>${escapeHtml(r)}</option>`).join('')}
        </select>`
      : `<span class="nash-team-role">${escapeHtml(m.role)}</span>`;
    return `<div class="nash-team-row">
              <span class="nash-team-avatar">${escapeHtml(initialsFromName(memberName, m.email))}</span>
              <div class="nash-team-row__info">
                <strong>${escapeHtml(memberName)}</strong>
                <span>${escapeHtml(m.email)} · ${active ? 'Okta verified in Nash' : 'Will verify via Okta on sign-in'}</span>
              </div>
              ${roleControl}
              ${editable ? `<button type="button" class="nash-team-remove" data-remove-email="${escapeHtml(m.email)}" aria-label="Remove ${escapeHtml(memberName)}">&times;</button>` : ''}
            </div>`;
  }).join('') : '<p class="nash-team-empty">No colleagues added yet.</p>'}
        </div>

        ${editable ? `<form class="nash-team-form" novalidate>
          <div class="nash-team-form__fields">
            <input
              type="email"
              name="email"
              class="nash-team-input"
              placeholder="Search or enter colleague@adobe.com"
              autocomplete="off"
              value="${escapeHtml(savedEmail)}"
              required
            >
            <select name="role" class="nash-team-select" aria-label="Role">
              ${TEAM_ROLES.map((r) => `<option value="${escapeHtml(r)}"${r === savedRole ? ' selected' : ''}>${escapeHtml(r)}</option>`).join('')}
            </select>
            <button type="submit" class="nash-team-add">Add</button>
          </div>
          ${suggestions.length ? `<div class="nash-team-suggestions">
            <div class="nash-team-suggestions__label">Already in Nash (Okta verified)</div>
            <div class="nash-team-suggestions__list">
              ${suggestions.map((u) => {
    const sName = formatMemberName(u.email, u.name);
    return `<button type="button" class="nash-team-suggestion" data-add-email="${escapeHtml(u.email)}" data-search="${escapeHtml(`${sName} ${u.email}`.toLowerCase())}">
                <span class="nash-team-suggestion__name">${escapeHtml(sName)}</span>
                <span class="nash-team-suggestion__email">${escapeHtml(u.email)}</span>
              </button>`;
  }).join('')}
            </div>
          </div>` : ''}
          <p class="nash-team-status${statusKind ? ` nash-team-status--${statusKind}` : ''}"${statusMsg ? '' : ' hidden'}>${escapeHtml(statusMsg)}</p>
        </form>` : ''}

        <div class="nash-team-modal__foot">
          <button type="button" class="nash-team-copy-btn">Copy share link</button>
          <span class="nash-team-foot-note">All members sign in with Adobe Okta</span>
        </div>
      </div>
    `;

    backdrop.querySelector('.nash-team-modal__close')?.addEventListener('click', close);

    const commitTeam = (next, okLabel, { refocusInput = false } = {}) => {
      pendingSync += 1;
      const syncId = pendingSync;
      statusKind = 'ok';
      statusMsg = `${okLabel} · Syncing…`;
      const syncPromise = saveTeamFor(slug, next, owner);
      onChange?.();
      render();
      if (refocusInput) backdrop.querySelector('.nash-team-input')?.focus();
      syncPromise.then((res) => {
        if (!backdrop.isConnected || syncId !== pendingSync) return;
        setStatus(
          res.synced
            ? okLabel
            : `${okLabel} locally (deploy App Builder to sync across browsers).`,
          'ok',
        );
      }).catch(() => {
        if (!backdrop.isConnected || syncId !== pendingSync) return;
        setStatus(`${okLabel} locally — sync failed, will retry on next change.`, 'err');
      });
    };

    const addMember = (rawEmail, role) => {
      const email = String(rawEmail || '').trim().toLowerCase();
      if (!isAdobeEmail(email)) {
        setStatus('Enter a valid @adobe.com email address (Okta required).', 'err');
        backdrop.querySelector('.nash-team-input')?.focus();
        return;
      }
      if (email === owner.toLowerCase()) {
        setStatus('The creator is already the opportunity owner.', 'err');
        return;
      }
      if (team.members.some((m) => m.email.toLowerCase() === email)) {
        setStatus(`${email} is already on this team.`, 'err');
        return;
      }
      const next = [...team.members, { email, role, addedAt: new Date().toISOString() }];
      commitTeam(next, `Added ${formatMemberName(email)} (${role}).`, { refocusInput: true });
    };

    backdrop.querySelector('.nash-team-copy-btn')?.addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      if (onCopyLink) {
        await onCopyLink();
      } else {
        await navigator.clipboard?.writeText(window.location.href).catch(() => {});
      }
      const prev = btn.textContent;
      btn.textContent = 'Link copied';
      window.setTimeout(() => { btn.textContent = prev; }, 1600);
    });

    backdrop.querySelectorAll('[data-role-email]').forEach((select) => {
      select.addEventListener('change', () => {
        const target = select.dataset.roleEmail.toLowerCase();
        const nextRole = select.value;
        const next = team.members.map((m) => (
          m.email.toLowerCase() === target ? { ...m, role: nextRole } : m
        ));
        commitTeam(next, `Updated ${formatMemberName(target)} to ${nextRole}.`);
      });
    });

    backdrop.querySelectorAll('[data-remove-email]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.removeEmail.toLowerCase();
        const next = team.members.filter((m) => m.email.toLowerCase() !== target);
        commitTeam(next, `Removed ${formatMemberName(target)}.`);
      });
    });

    const inputEl = backdrop.querySelector('.nash-team-input');
    const selectEl = backdrop.querySelector('.nash-team-select');
    const filterSuggestions = () => {
      const q = (inputEl?.value || '').trim().toLowerCase();
      backdrop.querySelectorAll('.nash-team-suggestion').forEach((chip) => {
        const hay = chip.dataset.search || '';
        chip.hidden = Boolean(q && !hay.includes(q));
      });
    };
    inputEl?.addEventListener('input', filterSuggestions);
    if (savedEmail) filterSuggestions();
    if (wasFocused) {
      inputEl?.focus();
      inputEl?.setSelectionRange(savedEmail.length, savedEmail.length);
    }

    backdrop.querySelectorAll('[data-add-email]').forEach((btn) => {
      btn.addEventListener('click', () => {
        addMember(btn.dataset.addEmail, selectEl?.value || 'AE');
      });
    });

    backdrop.querySelector('.nash-team-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      addMember(form.elements.email.value, form.elements.role.value || 'AE');
    });
  };

  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close();
  });

  document.body.appendChild(backdrop);
  render();
  loadTeamState().then(() => {
    if (backdrop.isConnected && pendingSync === 0) render({ preserveInput: true });
  });
}
