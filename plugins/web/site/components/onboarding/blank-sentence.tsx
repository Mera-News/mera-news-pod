'use client';

import { useState, type ReactNode, type Ref } from 'react';
import { cn } from '@/lib/utils';

/** Where the copy puts the blank. */
export const BLANK_TOKEN = '{blank}';

/** The text before and after the blank; a template with no token puts the blank last. */
export function splitSentence(template: string): { before: string; after: string } {
  const [head, ...rest] = template.split(BLANK_TOKEN);
  return { before: (head ?? '').trim(), after: rest.join(' ').trim() };
}

const TEXT = 'text-[30px] leading-[1.5] font-semibold tracking-[-0.02em] max-md:text-[26px]';

/**
 * The question: a sentence with a blank on its own full-width line, an underline that turns the
 * accent colour while focused, with a waiting caret while it is empty. Return submits; the field grows
 * as it wraps. Screen readers get one field named by the sentence with the field's name in the blank.
 */
export function BlankSentence({
  template,
  value,
  onChange,
  fieldLabel,
  hint,
  onSubmit,
  onFocus,
  onBlur,
  inputRef,
  autoFocus,
  lead,
  maxLength,
}: {
  template: string;
  value: string;
  onChange: (text: string) => void;
  /** The field's name for screen readers ("Country"). */
  fieldLabel: string;
  /** Shown faint in the empty blank. */
  hint?: string;
  onSubmit?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  inputRef?: Ref<HTMLTextAreaElement>;
  autoFocus?: boolean;
  /** Drawn inside the blank before the field (Sources' publication chips). */
  lead?: ReactNode;
  maxLength?: number;
}) {
  const [focused, setFocused] = useState(false);
  const { before, after } = splitSentence(template);
  return (
    <div className="flex flex-col gap-2">
      {before && (
        <p aria-hidden className={TEXT}>
          {before}
        </p>
      )}
      <div className={cn('flex flex-wrap items-center gap-1.5 border-b-2 transition-colors', focused ? 'border-primary' : 'border-muted-foreground/60')}>
        {lead}
        {!focused && !value && <span aria-hidden className="h-[30px] w-0.5 animate-pulse bg-primary motion-reduce:animate-none" />}
        <textarea
          ref={inputRef}
          rows={1}
          value={value}
          autoFocus={autoFocus}
          maxLength={maxLength}
          placeholder={hint}
          aria-label={[before, fieldLabel, after].filter(Boolean).join(' ')}
          // One line of text: Return submits, and a pasted line break becomes a space.
          onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' '))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              onSubmit?.();
            }
          }}
          onFocus={() => {
            setFocused(true);
            onFocus?.();
          }}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          // Important on a phone: the site's unlayered 16px rule for fields (no zoom in Safari) would beat the utility.
          className={cn(TEXT, 'max-md:text-[26px]! min-w-20 flex-1 resize-none bg-transparent py-0.5 outline-none [field-sizing:content] placeholder:text-muted-foreground/70 focus-visible:outline-none')}
        />
      </div>
      {after && (
        <p aria-hidden className={TEXT}>
          {after}
        </p>
      )}
    </div>
  );
}
