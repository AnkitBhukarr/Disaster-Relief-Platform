import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import LocationPicker from '../../components/LocationPicker.jsx';
import Disclaimer from '../../components/Disclaimer.jsx';
import { ErrorState, Field } from '../../components/ui.jsx';
import { api } from '../../lib/api.js';
import { CATEGORIES, CONTACT_VISIBILITY, URGENCY } from '../../lib/constants.js';
import { toPoint } from '../../lib/format.js';

const DRAFT_KEY = 'relieflink-report-draft';
const HELP_CATEGORIES = ['FOOD', 'WATER', 'SHELTER', 'MEDICAL', 'EVACUATION', 'OTHER'];
const MAX_IMAGE = 5 * 1024 * 1024;
const empty = { category: '', title: '', description: '', urgency: '', peopleAffected: '', locationLabel: '', contactName: '', contactPhone: '', contactVisibility: 'COORDINATORS_ONLY', pin: null };

export default function ReportFormPage() {
  const [params] = useSearchParams();
  const isHelp = params.get('type') === 'help';
  const navigate = useNavigate();
  // Restore an unsent draft so nothing typed is lost after a failed submit or reload.
  const [form, setForm] = useState(() => {
    try {
      return { ...empty, ...JSON.parse(sessionStorage.getItem(DRAFT_KEY) || '{}') };
    } catch {
      return empty;
    }
  });
  const [image, setImage] = useState(null);
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(form));
  }, [form]);

  const categories = useMemo(() => (isHelp ? CATEGORIES.filter((c) => HELP_CATEGORIES.includes(c.value)) : CATEGORIES), [isHelp]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));

  const validate = () => {
    const e = {};
    if (!form.category) e.category = 'Choose what kind of help is needed';
    if (form.title.trim().length < 3) e.title = 'Add a short title (at least 3 characters)';
    if (form.description.trim().length < 10) e.description = 'Describe the situation in a sentence or two';
    if (!form.urgency) e.urgency = 'Choose how urgent this is';
    if (!form.pin) e.pin = 'Place a pin on the map or use your location';
    if (form.contactPhone && !/^[+\d][\d\s()-]{4,}$/.test(form.contactPhone)) e.contactPhone = 'Phone number looks invalid';
    if (image && image.size > MAX_IMAGE) e.image = 'Image must be 5 MB or smaller';
    if (image && !['image/jpeg', 'image/png', 'image/webp'].includes(image.type)) e.image = 'Use a JPEG, PNG or WebP image';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    setServerError(null);
    if (!validate()) {
      document.querySelector('.has-error input, .has-error textarea, .has-error select')?.focus();
      return;
    }
    const payload = {
      category: form.category,
      title: form.title.trim(),
      description: form.description.trim(),
      urgency: form.urgency,
      location: toPoint(form.pin.lat, form.pin.lng),
      contactVisibility: form.contactVisibility,
      ...(form.peopleAffected !== '' ? { peopleAffected: Number(form.peopleAffected) } : {}),
      ...(form.locationLabel.trim() ? { locationLabel: form.locationLabel.trim() } : {}),
      ...(form.contactName.trim() ? { contactName: form.contactName.trim() } : {}),
      ...(form.contactPhone.trim() ? { contactPhone: form.contactPhone.trim() } : {}),
    };
    setBusy(true);
    try {
      let data;
      if (image) {
        const fd = new FormData();
        fd.append('payload', JSON.stringify(payload));
        fd.append('image', image);
        data = await api.post('/reports', fd);
      } else {
        data = await api.post('/reports', payload);
      }
      sessionStorage.removeItem(DRAFT_KEY);
      navigate(`/report/submitted/${data.referenceCode}`, { state: { submittedAt: data.submittedAt, status: data.status } });
    } catch (err) {
      setServerError(err); // form state is untouched, so the user can retry
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page narrow">
      <h1>{isHelp ? 'Request help' : 'Report an incident'}</h1>
      <Disclaimer compact />
      <form className="card form" onSubmit={submit} noValidate>
        <fieldset className={errors.category ? 'has-error' : ''}>
          <legend>What is needed? *</legend>
          <div className="choice-grid">
            {categories.map((c) => (
              <label key={c.value} className={`choice ${form.category === c.value ? 'checked' : ''}`}>
                <input type="radio" name="category" value={c.value} checked={form.category === c.value} onChange={set('category')} />
                <span aria-hidden="true">{c.icon}</span> {c.label}
              </label>
            ))}
          </div>
          {errors.category && <div className="field-error">{errors.category}</div>}
        </fieldset>

        <Field label="Short title *" id="title" error={errors.title} hint="For example: “Drinking water needed near community hall”">
          <input id="title" maxLength={120} value={form.title} onChange={set('title')} />
        </Field>

        <Field label="What is happening? *" id="description" error={errors.description} hint="Who needs help, what has happened, anything responders should know. Avoid sharing private medical details.">
          <textarea id="description" rows={4} maxLength={2000} value={form.description} onChange={set('description')} />
        </Field>

        <fieldset className={errors.urgency ? 'has-error' : ''}>
          <legend>How urgent is it? *</legend>
          <div className="choice-grid urgency">
            {URGENCY.map((u) => (
              <label key={u.value} className={`choice urgency-${u.value.toLowerCase()} ${form.urgency === u.value ? 'checked' : ''}`}>
                <input type="radio" name="urgency" value={u.value} checked={form.urgency === u.value} onChange={set('urgency')} />
                <span>
                  <strong>{u.label}</strong>
                  <small>{u.hint}</small>
                </span>
              </label>
            ))}
          </div>
          {errors.urgency && <div className="field-error">{errors.urgency}</div>}
        </fieldset>

        <Field label="Number of people affected (optional)" id="people">
          <input id="people" type="number" min={0} max={100000} inputMode="numeric" value={form.peopleAffected} onChange={set('peopleAffected')} />
        </Field>

        <fieldset className={errors.pin ? 'has-error' : ''}>
          <legend>Where? *</legend>
          <LocationPicker value={form.pin} onChange={set('pin')} error={errors.pin} />
          {errors.pin && <div className="field-error">{errors.pin}</div>}
          <Field label="Landmark or area description (optional)" id="locationLabel" hint="e.g. “Behind the government school”. Avoid exact house numbers.">
            <input id="locationLabel" maxLength={200} value={form.locationLabel} onChange={set('locationLabel')} />
          </Field>
        </fieldset>

        <Field label="Photo (optional)" id="image" error={errors.image} hint="JPEG, PNG or WebP, up to 5 MB. Only coordinators and the assigned responder can see it.">
          <input id="image" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setImage(e.target.files?.[0] ?? null)} />
        </Field>

        <fieldset>
          <legend>Contact (optional)</legend>
          <p className="hint">
            Contact details are never shown on the public map. Choose who may see them. Leave blank to stay anonymous — keep your reference code to
            check the status.
          </p>
          <div className="row wrap">
            <Field label="Name" id="contactName">
              <input id="contactName" maxLength={100} autoComplete="name" value={form.contactName} onChange={set('contactName')} />
            </Field>
            <Field label="Phone" id="contactPhone" error={errors.contactPhone}>
              <input id="contactPhone" type="tel" maxLength={30} autoComplete="tel" value={form.contactPhone} onChange={set('contactPhone')} />
            </Field>
          </div>
          <Field label="Who can see my contact details?" id="contactVisibility">
            <select id="contactVisibility" value={form.contactVisibility} onChange={set('contactVisibility')}>
              {CONTACT_VISIBILITY.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
        </fieldset>

        <ErrorState error={serverError} />
        <button className="btn btn-block btn-large" disabled={busy}>
          {busy ? 'Submitting…' : 'Submit report'}
        </button>
        <p className="hint center">Your report will be marked UNVERIFIED until a coordinator reviews it.</p>
      </form>
    </div>
  );
}
