import {t} from '../../i18n/ui.mjs';
export function LayerStatus({ label, result, onRetry }) {
  if (result.status === 'ready') return null;

  return (
    <div className="layer-status" role="status">
      {result.status === 'loading' && `Loading ${label}…`}
      {result.status === 'empty' && `No ${label} were returned.`}
      {result.status === 'error' && (
        <>
          <span>Could not load {label}.</span>
          <button className="text-button" type="button" onClick={onRetry}>{t("Retry")}</button>
        </>
      )}
    </div>
  );
}
