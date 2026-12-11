import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Field } from '../../components/ui.jsx';
import StatusCard from './StatusCard.jsx';

export default function StatusLookupPage() {
  const [params, setParams] = useSearchParams();
  const code = params.get('code') || '';
  const [input, setInput] = useState(code);
  const valid = /^DR-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(input.trim().toUpperCase());

  return (
    <div className="page narrow">
      <h1>Check report status</h1>
      <form
        className="card form"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) setParams({ code: input.trim().toUpperCase() });
        }}
      >
        <Field label="Reference code" id="ref" hint="Looks like DR-AB12-CD34" error={input && !valid ? 'That does not look like a reference code' : null}>
          <input id="ref" value={input} onChange={(e) => setInput(e.target.value)} autoCapitalize="characters" placeholder="DR-XXXX-XXXX" />
        </Field>
        <button className="btn" disabled={!valid}>
          Check status
        </button>
      </form>
      {code && <StatusCard key={code} code={code} />}
    </div>
  );
}
