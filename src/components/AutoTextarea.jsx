import { useLayoutEffect, useRef } from 'react';

/** A textarea that grows with its content. */
export default function AutoTextarea({ value, onChange, minRows = 3, ...rest }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return <textarea ref={ref} rows={minRows} value={value} onChange={onChange} {...rest} />;
}
