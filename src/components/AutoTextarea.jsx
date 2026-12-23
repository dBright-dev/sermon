import { useCallback, useLayoutEffect, useRef } from 'react';

/** A textarea that grows with its content. `inputRef` gives the parent the element. */
export default function AutoTextarea({ value, onChange, minRows = 3, inputRef, ...rest }) {
  const ref = useRef(null);
  const setRef = useCallback((el) => {
    ref.current = el;
    if (typeof inputRef === 'function') inputRef(el); else if (inputRef) inputRef.current = el;
  }, [inputRef]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return <textarea ref={setRef} rows={minRows} value={value} onChange={onChange} {...rest} />;
}
