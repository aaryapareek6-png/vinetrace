// Lets any screen open the shared edit form (screens/edit/EditRecordScreen)
// over whatever is showing, without losing that screen's place. `version`
// goes up after a saved edit so pages showing the record reload.

import React, { createContext, useContext } from 'react';
import { EditKind } from './editing';

export interface EditRequest {
  kind: EditKind;
  id: string;
  /** Shown under the edit form's title, e.g. "Lot L-0002". */
  label?: string;
}

interface EditContextValue {
  openEdit: (req: EditRequest) => void;
  version: number;
  /** Correct is the owner's: false for everyone else (their rows are not tappable). */
  canEdit: boolean;
  /** Something was changed or deleted elsewhere: pages showing records reload. */
  changed: () => void;
}

const EditContext = createContext<EditContextValue>({ openEdit: () => {}, version: 0, canEdit: false, changed: () => {} });

export const EditProvider = EditContext.Provider;

export function useEditing(): EditContextValue {
  return useContext(EditContext);
}
