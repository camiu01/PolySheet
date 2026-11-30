/** @file Offer another installed version of the character's game, showing the move plan before any write. */
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw } from 'lucide-react';
import type { Character, StoredSystem } from '../domain/model';
import { otherVersions, type MigrationPlan } from '../engine/migration';
import { db } from '../persistence/db';
import { migrateCharacter, previewMigration } from '../persistence/migration';
import { it } from './it';
import { Modal, type Run } from './shared';

export function VersionSwitch({ character, system, run }: { character: Character; system: StoredSystem; run: Run }) {
  const systems = useLiveQuery(() => db.systems.toArray(), []);
  const [target, setTarget] = useState<StoredSystem | null>(null);
  const [plan, setPlan] = useState<MigrationPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [latest] = otherVersions(systems ?? [], system);
  if (!latest) return null;
  const close = () => { if (!busy) { setTarget(null); setPlan(null); } };
  const open = () => void run(async () => {
    setTarget(latest); setPlan(null);
    setPlan(await previewMigration(character.id, latest.key));
  });
  const confirm = () => {
    if (!target) return;
    setBusy(true);
    // The sheet re-renders on the target version once the transaction commits.
    void run(() => migrateCharacter(character.id, target.key), it.migrationDone)
      .finally(() => { setBusy(false); setTarget(null); setPlan(null); });
  };
  return <>
    <div className="notice setup-notice" role="note"><RefreshCw size={20} aria-hidden="true" />
      <div><strong>{it.migrationAvailable(latest.definition.name, latest.definition.version)}</strong><p>{it.migrationHelp}</p></div>
      <button type="button" className="button secondary" onClick={open}>{it.migrationAction(latest.definition.version)}</button></div>
    {target && <Modal title={it.migrationTitle} onClose={close}>
      <p className="muted">{system.definition.name} · v{system.definition.version} → v{target.definition.version} <span className="mono">{target.digest.slice(0, 6)}</span></p>
      {!plan ? <p role="status">{it.loading}</p> : plan.conflicts.length
        ? <><p role="alert" className="error-text">{it.migrationBlocked}</p>
          <ul className="migration-conflicts">{plan.conflicts.slice(0, 50).map((conflict, index) =>
            <li key={index}><strong>{conflict.where}</strong>: {conflict.message}</li>)}</ul></>
        : <p>{it.migrationReady(plan.resourceIds.length)}</p>}
      <div className="modal-actions">
        <button type="button" className="button secondary" disabled={busy} onClick={close}>{it.cancel}</button>
        <button type="button" className="button primary" disabled={busy || !plan || plan.conflicts.length > 0} onClick={confirm}>{it.migrationConfirm}</button>
      </div>
    </Modal>}
  </>;
}
