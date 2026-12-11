import { Link } from 'react-router-dom';
import Disclaimer from '../../components/Disclaimer.jsx';

export default function LandingPage() {
  return (
    <div className="page">
      <section className="hero">
        <h1>Report needs. Coordinate help. Track every request.</h1>
        <p className="lead">
          ReliefLink turns community reports during floods, storms, fires and other disasters into verified, prioritised and trackable relief tasks
          for local coordinators, volunteers and relief organisations.
        </p>
        <Disclaimer />
        <div className="cta-grid">
          <Link to="/report?type=incident" className="cta cta-primary">
            <span className="cta-icon" aria-hidden="true">🚨</span>
            <span>
              <strong>Report an incident</strong>
              <small>Flooding, damage, people at risk</small>
            </span>
          </Link>
          <Link to="/report?type=help" className="cta">
            <span className="cta-icon" aria-hidden="true">🤝</span>
            <span>
              <strong>Request help</strong>
              <small>Food, water, shelter, medicine</small>
            </span>
          </Link>
          <Link to="/status" className="cta">
            <span className="cta-icon" aria-hidden="true">🔎</span>
            <span>
              <strong>View status</strong>
              <small>Use your reference code</small>
            </span>
          </Link>
        </div>
      </section>

      <section className="how">
        <h2>How it works</h2>
        <ol className="steps">
          <li>
            <strong>1. Report</strong> — anyone can submit a report in under a minute. No account needed. You get a reference code.
          </li>
          <li>
            <strong>2. Review</strong> — a trained coordinator checks it. Until then it is clearly labelled <em>UNVERIFIED</em>.
          </li>
          <li>
            <strong>3. Assign</strong> — verified reports are prioritised using open criteria and assigned to a volunteer or organisation.
          </li>
          <li>
            <strong>4. Track</strong> — every status change is recorded and shared live with the people who need it.
          </li>
        </ol>
        <p className="muted small">
          Your contact details are only shown to the people you choose. Public maps show approximate areas, never exact addresses or phone
          numbers. <Link to="/map">See the live map of verified reports</Link>.
        </p>
      </section>
    </div>
  );
}
