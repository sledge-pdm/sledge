import ConfigForm from '~/components/config/ConfigForm';
import { ErrorTypes, InitialLoadTypes } from '~/features/io/types/LoadError';
import { reportInitialLoadError } from '~/routes/editor/loadError';
import { pageRoot } from '~/styles/styles';
import { showMainWindow } from '~/utils/WindowUtils';

export default function Settings() {
  return (
    <div class={pageRoot}>
      <ConfigForm
        onLoaded={() => void showMainWindow()}
        onLoadError={(e) => {
          void reportInitialLoadError(InitialLoadTypes.UNKNOWN, {
            type: ErrorTypes.UNKNOWN_ERROR,
            detail: `Unknown error while settings window load.\n${e}`,
            stacktrace: e instanceof Error ? e.stack : undefined,
          });
        }}
      />
    </div>
  );
}
