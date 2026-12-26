// Web (localhost) version of DateField — Metro picks this file over
// DateField.tsx when bundling for the browser. Same props, same look.
import React from 'react';
import { WebDateInput } from './webDateInput';

interface Props {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
  error?: string;
  required?: boolean;
}

export function DateField(props: Props) {
  return <WebDateInput kind="date" {...props} />;
}
