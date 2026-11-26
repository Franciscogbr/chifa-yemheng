import { useEffect, useRef, useState } from 'react';
import type { ComponentProps } from 'react';

type NumericInputProps = ComponentProps<'input'>;

function isZero(value: NumericInputProps['value']): boolean {
  return value === 0 || (typeof value === 'string' && value.trim() !== '' && Number(value) === 0);
}

function displayValue(value: NumericInputProps['value']): string {
  return value == null || isZero(value) ? '' : String(value);
}

export function NumericInput({
  defaultValue,
  onBlur,
  onChange,
  onFocus,
  placeholder,
  value,
  ...props
}: NumericInputProps) {
  const initialValue = value ?? defaultValue;
  const placeholderValue = value ?? defaultValue;
  const [draft, setDraft] = useState(() => displayValue(initialValue));
  const [focused, setFocused] = useState(false);
  const lastValue = useRef(value);

  useEffect(() => {
    if (value === undefined || focused || Object.is(lastValue.current, value)) return;
    lastValue.current = value;
    setDraft(displayValue(value));
  }, [focused, value]);

  return (
    <input
      {...props}
      type="number"
      value={draft}
      placeholder={placeholder ?? (isZero(placeholderValue) ? '0' : undefined)}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      onChange={(event) => {
        setDraft(event.currentTarget.value);
        onChange?.(event);
      }}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
    />
  );
}
