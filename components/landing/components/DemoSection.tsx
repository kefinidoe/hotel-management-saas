import { FormEvent, useEffect, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Lock, X } from 'lucide-react';
const frontDeskImg = "/images/landing/front-desk.jpg";
import type { SelectedPricingPlan } from '../config/pricing';
import { siteConfig } from '../config/site';

interface DemoSectionProps {
  selectedPlan?: SelectedPricingPlan | null;
  onClearSelectedPlan?: () => void;
}

interface DemoFormData {
  fullName: string;
  businessEmail: string;
  hotelName: string;
  phoneNumber: string;
  country: string;
  roomCount: string;
  message: string;
  honeypot: string;
}

type FormErrors = Partial<Record<keyof DemoFormData, string>>;

const initialForm: DemoFormData = {
  fullName: '',
  businessEmail: '',
  hotelName: '',
  phoneNumber: '',
  country: '',
  roomCount: '',
  message: '',
  honeypot: '',
};

const walkthroughTopics = [
  'Reservations queue & front desk check-in / check-out',
  'Room categories, 4-stage housekeeping & maintenance holds',
  'Restaurant POS, storeroom inventory, purchases & recipes',
  'Multi-folio balances, recorded payments & audit trails',
];

export function validateDemoForm(data: DemoFormData): FormErrors {
  const errors: FormErrors = {};

  if (!data.fullName.trim()) {
    errors.fullName = 'Please enter your full name.';
  }
  if (!data.businessEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.businessEmail)) {
    errors.businessEmail = 'Please enter a valid business email address.';
  }
  if (!data.hotelName.trim()) {
    errors.hotelName = 'Please enter your hotel or business name.';
  }
  if (!data.phoneNumber.trim() || data.phoneNumber.trim().length < 7) {
    errors.phoneNumber = 'Please enter a valid phone number.';
  }
  if (!data.country.trim()) {
    errors.country = 'Please enter your country.';
  }
  const roomsNum = Number(data.roomCount);
  if (!data.roomCount.trim() || Number.isNaN(roomsNum) || roomsNum < 1 || roomsNum > 10000) {
    errors.roomCount = 'Please enter an estimated number of rooms (1 or more).';
  }

  return errors;
}

export function DemoSection({ selectedPlan = null, onClearSelectedPlan }: DemoSectionProps = {}) {
  const [formData, setFormData] = useState<DemoFormData>(initialForm);
  const [errors, setErrors] = useState<FormErrors>({});
  const [status, setStatus] = useState<'idle' | 'submitting' | 'submitted' | 'error'>('idle');
  const [submitError, setSubmitError] = useState<string>('');
  const [submittedContext, setSubmittedContext] = useState<{
    hotelName: string;
    roomCount: string;
  } | null>(null);

  const endpointReady = siteConfig.isDemoEndpointConfigured;

  useEffect(() => {
    if (!selectedPlan) return;
    setFormData((prev) => ({
      ...prev,
      roomCount: selectedPlan.suggestedRoomCount,
    }));
    setErrors((prev) => (prev.roomCount ? { ...prev, roomCount: undefined } : prev));
    setStatus((prev) => (prev === 'submitted' ? 'idle' : prev));
  }, [selectedPlan]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!endpointReady || !siteConfig.demoEndpointUrl) {
      return;
    }

    if (formData.honeypot.trim() !== '') {
      return;
    }

    const validationErrors = validateDemoForm(formData);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setStatus('submitting');
    setSubmitError('');

    const trimmedHotel = formData.hotelName.trim();
    const trimmedRooms = formData.roomCount.trim();
    const trimmedNotes = formData.message.trim();
    const planNote = selectedPlan
      ? `[Selected band: ${selectedPlan.roomBand} · ${selectedPlan.priceSummary} (${selectedPlan.interval === 'yearly' ? 'Annual' : 'Monthly'})]`
      : '';
    const combinedMessage = [planNote, trimmedNotes].filter(Boolean).join('\n\n');

    try {
      const response = await fetch(siteConfig.demoEndpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: formData.fullName.trim(),
          businessEmail: formData.businessEmail.trim(),
          hotelName: trimmedHotel,
          phoneNumber: formData.phoneNumber.trim(),
          country: formData.country.trim(),
          roomCount: Number(formData.roomCount),
          message: combinedMessage,
        }),
      });

      if (!response.ok) {
        const body = await response.json().catch(() => null);
        const message =
          body && typeof body === "object" && typeof body.error === "string" && body.error.trim()
            ? body.error.trim()
            : "We could not deliver your demo request right now. Please try again later or email info@imarishalodge.com directly.";
        setStatus('error');
        setSubmitError(message);
        return;
      }

      setSubmittedContext({ hotelName: trimmedHotel, roomCount: trimmedRooms });
      setStatus('submitted');
      setFormData(initialForm);
      onClearSelectedPlan?.();
    } catch {
      setStatus('error');
      setSubmitError(
        'We could not deliver your demo request right now. Please try again later or use the verified contact address if listed.'
      );
    }
  }

  function updateField(field: keyof DemoFormData, value: string) {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  }

  return (
    <section
      id="demo"
      aria-labelledby="demo-heading"
      className="scroll-mt-20 border-b border-[#DCD7CC] bg-[#ECE7DC] py-16 sm:py-20 lg:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-start">
          {/* Left Context & SaaS-Graded Hospitality Card */}
          <div className="space-y-6 lg:col-span-5">
            <div>
              <p className="text-xs font-semibold tracking-wide text-[#116E68]">
                Request a demonstration
              </p>
              <h2
                id="demo-heading"
                className="mt-2 font-sans text-2xl font-bold tracking-tight text-[#14263D] [text-wrap:balance] sm:text-3xl lg:text-4xl"
              >
                See how Imarisha Lodge fits{' '}
                <em className="font-display italic font-medium text-[#116E68]">
                  your property’s workflows.
                </em>
              </h2>
              <p className="mt-3 text-base leading-relaxed text-[#556375]">
                Walk through front desk reservations, room housekeeping, restaurant POS, guest
                folios, and management reporting with our team.
              </p>
            </div>

            <div className="overflow-hidden rounded-2xl border border-[#14263D] bg-[#14263D] text-white shadow-[0_20px_40px_-18px_rgba(20,38,61,0.5)]">
              <div className="relative h-44 w-full overflow-hidden border-b border-white/12">
                <img
                  src={frontDeskImg}
                  alt="Modern hotel reception counter ready for guest arrivals"
                  loading="lazy"
                  decoding="async"
                  className="h-full w-full object-cover"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-[#14263D] via-[#14263D]/45 to-transparent"
                />
                <div className="absolute inset-x-5 bottom-3 flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">Guided Walkthrough Agenda</span>
                  <span className="font-medium text-[#8DDED2]">
                    {endpointReady ? 'Live onboarding' : 'Schedule ready'}
                  </span>
                </div>
              </div>

              <div className="p-6">
                <ul className="space-y-3">
                  {walkthroughTopics.map((topic) => (
                    <li key={topic} className="flex items-start gap-2.5 text-sm text-white/90">
                      <Check
                        className="mt-0.5 h-4 w-4 shrink-0 text-[#20A99B]"
                        aria-hidden="true"
                      />
                      <span>{topic}</span>
                    </li>
                  ))}
                </ul>

                <div className="mt-5 border-t border-white/12 pt-4">
                  <div className="text-sm font-semibold text-[#D7BA83]">
                    {endpointReady ? '30-day free trial included' : 'Direct portal & email setup'}
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed text-white/75">
                    {endpointReady
                      ? 'Share your property details and our onboarding team will reply to your business email with a live walkthrough and workspace setup.'
                      : 'Explore the full interactive workspace preview above, or reach us directly via our property enquiries address.'}
                  </p>

                  {siteConfig.contactEmail && (
                    <div className="mt-3 space-y-1.5 border-t border-white/12 pt-3 text-sm text-white">
                      <p>
                        Direct enquiries:{' '}
                        <a
                          href={`mailto:${siteConfig.contactEmail}`}
                          className="cursor-pointer font-medium text-[#8DDED2] underline underline-offset-4 hover:text-white"
                        >
                          {siteConfig.contactEmail}
                        </a>
                      </p>
                      <p className="text-xs text-white/80">
                        WhatsApp:{' '}
                        <a
                          href={siteConfig.whatsappHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="cursor-pointer font-medium text-[#8DDED2] underline underline-offset-4 hover:text-white"
                        >
                          {siteConfig.whatsappDisplayNumber}
                        </a>
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right Form Container */}
          <div className="overflow-hidden rounded-2xl border border-[#DCD7CC] bg-[#FAF8F4] shadow-[0_18px_36px_-18px_rgba(20,38,61,0.16)] lg:col-span-7">
            <div className="flex items-center justify-between bg-[#14263D] px-6 py-4 text-white sm:px-8">
              <span className="text-sm font-semibold">Property Walkthrough Request</span>
              <span className="text-xs text-[#D7BA83]">
                {endpointReady ? 'Same-day follow-up' : 'Enquiry details'}
              </span>
            </div>

            <div className="p-6 sm:p-8">
              {!endpointReady && (
                <div
                  role="status"
                  className="mb-6 flex items-start gap-3 rounded-xl border border-[#C6BEB0] bg-[#ECE7DC] p-4 text-sm text-[#14263D]"
                >
                  <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#997238]" aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-[#14263D]">
                      Walkthrough enquiry routing pending connection.
                    </span>{' '}
                    <span className="text-[#556375]">
                      This request form activates automatically once your enquiry endpoint is connected in site settings.
                    </span>
                  </div>
                </div>
              )}

              {status === 'submitted' ? (
                <div
                  role="status"
                  className="rounded-xl border border-[#168C83]/40 bg-[#E7F2EF] p-6 text-left"
                >
                  <div className="flex items-center gap-2.5 text-[#116E68]">
                    <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <h3 className="text-lg font-semibold text-[#14263D]">Walkthrough request received</h3>
                  </div>
                  <p className="mt-2 text-sm leading-relaxed text-[#556375]">
                    {submittedContext
                      ? `Your demo request for ${submittedContext.hotelName} (${submittedContext.roomCount} rooms) has been sent. Our onboarding team will reply to your business email shortly.`
                      : 'Your demo enquiry has been received. Our onboarding team will reply with your walkthrough schedule shortly.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setStatus('idle');
                      setSubmittedContext(null);
                    }}
                    className="lp-btn-secondary mt-4 text-xs"
                  >
                    Send another enquiry
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} noValidate className="space-y-4">
                  {selectedPlan && (
                    <div
                      role="status"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#168C83]/30 bg-[#E7F2EF]/80 px-3.5 py-2.5 text-xs text-[#14263D]"
                    >
                      <span>
                        <span className="font-semibold text-[#116E68]">Selected plan:</span>{' '}
                        {selectedPlan.roomBand} · {selectedPlan.priceSummary} (
                        {selectedPlan.interval === 'yearly' ? 'Annual' : 'Monthly'})
                      </span>
                      {onClearSelectedPlan && (
                        <button
                          type="button"
                          onClick={onClearSelectedPlan}
                          aria-label="Clear selected plan"
                          className="inline-flex cursor-pointer items-center gap-1 font-medium text-[#556375] transition-colors hover:text-[#14263D]"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Clear</span>
                        </button>
                      )}
                    </div>
                  )}
                  <div className="hidden" aria-hidden="true">
                    <label htmlFor="demo-company-website">Website</label>
                    <input
                      id="demo-company-website"
                      name="company_website"
                      type="text"
                      tabIndex={-1}
                      autoComplete="off"
                      value={formData.honeypot}
                      onChange={(e) => updateField('honeypot', e.target.value)}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="demo-full-name"
                        className="block text-xs font-semibold text-[#14263D]"
                      >
                        Full name <span className="text-[#997238]">*</span>
                      </label>
                      <input
                        id="demo-full-name"
                        name="fullName"
                        type="text"
                        required
                        disabled={!endpointReady}
                        value={formData.fullName}
                        onChange={(e) => updateField('fullName', e.target.value)}
                        aria-invalid={Boolean(errors.fullName)}
                        aria-describedby={errors.fullName ? 'demo-full-name-error' : undefined}
                        placeholder="e.g. Operations Manager"
                        className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-[#DCD7CC] bg-white px-3.5 py-2 text-sm text-[#1E293B] transition-colors placeholder:text-[#556375]/60 focus:border-[#168C83] focus:ring-2 focus:ring-[#168C83]/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#ECE7DC]/60"
                      />
                      {errors.fullName && (
                        <p id="demo-full-name-error" className="mt-1 text-xs text-red-700">
                          {errors.fullName}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="demo-business-email"
                        className="block text-xs font-semibold text-[#14263D]"
                      >
                        Business email <span className="text-[#997238]">*</span>
                      </label>
                      <input
                        id="demo-business-email"
                        name="businessEmail"
                        type="email"
                        required
                        disabled={!endpointReady}
                        value={formData.businessEmail}
                        onChange={(e) => updateField('businessEmail', e.target.value)}
                        aria-invalid={Boolean(errors.businessEmail)}
                        aria-describedby={errors.businessEmail ? 'demo-email-error' : undefined}
                        placeholder="name@property.com"
                        className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-[#DCD7CC] bg-white px-3.5 py-2 text-sm text-[#1E293B] transition-colors placeholder:text-[#556375]/60 focus:border-[#168C83] focus:ring-2 focus:ring-[#168C83]/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#ECE7DC]/60"
                      />
                      {errors.businessEmail && (
                        <p id="demo-email-error" className="mt-1 text-xs text-red-700">
                          {errors.businessEmail}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="demo-hotel-name"
                        className="block text-xs font-semibold text-[#14263D]"
                      >
                        Hotel or business name <span className="text-[#997238]">*</span>
                      </label>
                      <input
                        id="demo-hotel-name"
                        name="hotelName"
                        type="text"
                        required
                        disabled={!endpointReady}
                        value={formData.hotelName}
                        onChange={(e) => updateField('hotelName', e.target.value)}
                        aria-invalid={Boolean(errors.hotelName)}
                        aria-describedby={errors.hotelName ? 'demo-hotel-error' : undefined}
                        placeholder="Property name"
                        className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-[#DCD7CC] bg-white px-3.5 py-2 text-sm text-[#1E293B] transition-colors placeholder:text-[#556375]/60 focus:border-[#168C83] focus:ring-2 focus:ring-[#168C83]/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#ECE7DC]/60"
                      />
                      {errors.hotelName && (
                        <p id="demo-hotel-error" className="mt-1 text-xs text-red-700">
                          {errors.hotelName}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="demo-phone"
                        className="block text-xs font-semibold text-[#14263D]"
                      >
                        Phone number <span className="text-[#997238]">*</span>
                      </label>
                      <input
                        id="demo-phone"
                        name="phoneNumber"
                        type="tel"
                        required
                        disabled={!endpointReady}
                        value={formData.phoneNumber}
                        onChange={(e) => updateField('phoneNumber', e.target.value)}
                        aria-invalid={Boolean(errors.phoneNumber)}
                        aria-describedby={errors.phoneNumber ? 'demo-phone-error' : undefined}
                        placeholder="+254 700 000 000"
                        className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-[#DCD7CC] bg-white px-3.5 py-2 text-sm text-[#1E293B] transition-colors placeholder:text-[#556375]/60 focus:border-[#168C83] focus:ring-2 focus:ring-[#168C83]/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#ECE7DC]/60"
                      />
                      {errors.phoneNumber && (
                        <p id="demo-phone-error" className="mt-1 text-xs text-red-700">
                          {errors.phoneNumber}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="demo-country"
                        className="block text-xs font-semibold text-[#14263D]"
                      >
                        Country <span className="text-[#997238]">*</span>
                      </label>
                      <input
                        id="demo-country"
                        name="country"
                        type="text"
                        required
                        disabled={!endpointReady}
                        value={formData.country}
                        onChange={(e) => updateField('country', e.target.value)}
                        aria-invalid={Boolean(errors.country)}
                        aria-describedby={errors.country ? 'demo-country-error' : undefined}
                        placeholder="e.g. Kenya"
                        className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-[#DCD7CC] bg-white px-3.5 py-2 text-sm text-[#1E293B] transition-colors placeholder:text-[#556375]/60 focus:border-[#168C83] focus:ring-2 focus:ring-[#168C83]/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#ECE7DC]/60"
                      />
                      {errors.country && (
                        <p id="demo-country-error" className="mt-1 text-xs text-red-700">
                          {errors.country}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="demo-rooms"
                        className="block text-xs font-semibold text-[#14263D]"
                      >
                        Number of rooms <span className="text-[#997238]">*</span>
                      </label>
                      <input
                        id="demo-rooms"
                        name="roomCount"
                        type="number"
                        min={1}
                        max={10000}
                        required
                        disabled={!endpointReady}
                        value={formData.roomCount}
                        onChange={(e) => updateField('roomCount', e.target.value)}
                        aria-invalid={Boolean(errors.roomCount)}
                        aria-describedby={errors.roomCount ? 'demo-rooms-error' : undefined}
                        placeholder="e.g. 24"
                        className="mt-1.5 block min-h-[44px] w-full rounded-xl border border-[#DCD7CC] bg-white px-3.5 py-2 text-sm text-[#1E293B] tabular-nums transition-colors placeholder:text-[#556375]/60 focus:border-[#168C83] focus:ring-2 focus:ring-[#168C83]/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#ECE7DC]/60"
                      />
                      {errors.roomCount && (
                        <p id="demo-rooms-error" className="mt-1 text-xs text-red-700">
                          {errors.roomCount}
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="demo-message"
                      className="block text-xs font-semibold text-[#14263D]"
                    >
                      Message (optional)
                    </label>
                    <textarea
                      id="demo-message"
                      name="message"
                      rows={3}
                      disabled={!endpointReady}
                      value={formData.message}
                      onChange={(e) => updateField('message', e.target.value)}
                      placeholder="Share which departments or workflows you would like to review."
                      className="mt-1.5 block w-full rounded-xl border border-[#DCD7CC] bg-white px-3.5 py-2.5 text-sm text-[#1E293B] transition-colors placeholder:text-[#556375]/60 focus:border-[#168C83] focus:ring-2 focus:ring-[#168C83]/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#ECE7DC]/60"
                    />
                  </div>

                  {status === 'error' && submitError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <div className="flex flex-col gap-2 pt-2 sm:flex-row sm:items-center sm:justify-between">
                    <button
                      type="submit"
                      disabled={!endpointReady || status === 'submitting'}
                      aria-disabled={!endpointReady || status === 'submitting'}
                      className="inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl bg-[#168C83] px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#116E68] disabled:translate-y-0 disabled:cursor-not-allowed disabled:bg-[#DCD7CC] disabled:text-[#556375] disabled:shadow-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#168C83]"
                    >
                      {!endpointReady
                        ? 'Enquiry endpoint not linked'
                        : status === 'submitting'
                          ? 'Submitting enquiry...'
                          : 'Request a Demo'}
                    </button>

                    {!endpointReady && siteConfig.contactEmail && (
                      <a
                        href={`mailto:${siteConfig.contactEmail}?subject=Imarisha%20Lodge%20Walkthrough%20Request`}
                        className="text-xs font-medium text-[#116E68] underline underline-offset-4 hover:text-[#14263D]"
                      >
                        Email {siteConfig.contactEmail} instead
                      </a>
                    )}
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
