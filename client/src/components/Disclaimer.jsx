import { DISCLAIMER } from '../lib/constants.js';

export default function Disclaimer({ compact = false }) {
  return (
    <aside className={`disclaimer ${compact ? 'compact' : ''}`} role="note" aria-label="Emergency disclaimer">
      <strong>⚠ Not an emergency service.</strong> {compact ? 'If someone is in immediate danger, contact local emergency services or authorities.' : DISCLAIMER}
    </aside>
  );
}
