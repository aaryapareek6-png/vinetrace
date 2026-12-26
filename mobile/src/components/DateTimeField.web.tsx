// Web (localhost) version of DateTimeField — Metro picks this file over
// DateTimeField.tsx when bundling for the browser. Same props, same look.
import React from 'react';
import { WebDateInput } from './webDateInput';

interface Props {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
  error?: string;
  required?: boolean;
}

export function DateTimeField(props: Props) {
  return <WebDateInput kind="datetime-local" {...props} />;
}
