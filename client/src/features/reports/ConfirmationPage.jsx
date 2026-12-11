import { Link, useParams } from 'react-router-dom';
import Disclaimer from '../../components/Disclaimer.jsx';
import StatusCard from './StatusCard.jsx';

export default function ConfirmationPage() {
  const { code } = useParams();
  return (
    <div className="page narrow">
      <h1>✔ Report received</h1>
      <p className="lead">
        Save your reference code <strong className="refcode inline">{code}</strong> — you can use it to check the status at any time.
      </p>
      <Disclaimer />
      <StatusCard code={code} />
      <div className="card">
        <h2>Safe next steps</h2>
        <ul>
          <li>If anyone is in immediate danger, contact local emergency services now.</li>
          <li>If it is safe to do so, move away from the danger. Do not enter flood water, fire areas or damaged buildings.</li>
          <li>Do not attempt a rescue unless you are trained and authorised.</li>
          <li>Keep this page open — it updates automatically when a coordinator reviews your report.</li>
        </ul>
      </div>
      <div className="row wrap">
        <Link to="/report" className="btn btn-secondary">
          Submit another report
        </Link>
        <Link to="/status" className="btn btn-ghost">
          Check another reference
        </Link>
      </div>
    </div>
  );
}
