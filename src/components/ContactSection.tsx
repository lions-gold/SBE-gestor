import React, { useRef, useState } from 'react';
import {
  Mail,
  MessageCircle,
  Send,
  CheckCircle2,
  Shield,
  ShieldCheck,
  Database,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { saveOfflineLead } from '../services/offlineSyncService';
import {
  checkSubmissionCooldown,
  createHumanCheckChallenge,
  HumanCheckChallenge,
  isHoneypotTriggered,
  isTooFastSubmission,
  recordSubmissionTimestamp,
  verifyHumanCheckChallenge,
} from '../utils/antiBotGuard';

export const ContactSection: React.FC = () => {
  const { t, tr } = useLanguage();
  const [name, setName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [message, setMessage] = useState('');
  const [companyWebsiteTrap, setCompanyWebsiteTrap] = useState('');
  const [humanChallenge, setHumanChallenge] = useState<HumanCheckChallenge>(() =>
    createHumanCheckChallenge()
  );
  const [humanAnswer, setHumanAnswer] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [whatsappHref, setWhatsappHref] = useState('');
  const mountedAtRef = useRef<number>(Date.now());

  const refreshHumanChallenge = () => {
    setHumanChallenge(createHumanCheckChallenge());
    setHumanAnswer('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim() || !phone.trim()) return;

    if (isHoneypotTriggered(companyWebsiteTrap)) {
      setFormError(
        tr(
          'Solicitud bloqueada por protección anti-bot.',
          'Request blocked by anti-bot protection.',
          '请求已被反机器人保护拦截。'
        )
      );
      return;
    }

    if (isTooFastSubmission(mountedAtRef.current, 750)) {
      setFormError(
        tr(
          'Por favor tómate un momento antes de enviar el formulario.',
          'Please take a moment before submitting the form.',
          '请稍等片刻后再提交表单。'
        )
      );
      return;
    }

    const cooldown = checkSubmissionCooldown('contact_lead', 15000, 10);
    if (!cooldown.allowed) {
      setFormError(
        tr(
          `Espera ${cooldown.waitSeconds}s antes de enviar otra consulta.`,
          `Please wait ${cooldown.waitSeconds}s before sending another inquiry.`,
          `请等待 ${cooldown.waitSeconds} 秒后再提交新咨询。`
        )
      );
      return;
    }

    if (!verifyHumanCheckChallenge(humanChallenge, humanAnswer)) {
      setFormError(
        tr(
          'Responde correctamente la suma de verificación humana.',
          'Please solve the human verification check correctly.',
          '请正确填写人工验证算术题结果。'
        )
      );
      refreshHumanChallenge();
      return;
    }

    recordSubmissionTimestamp('contact_lead');
    refreshHumanChallenge();

    saveOfflineLead({
      name: name.trim(),
      businessName: businessName.trim() || 'Comercio',
      phone: phone.trim(),
      city: city.trim() || undefined,
      message: message.trim() || 'Solicitud de demostración',
    });

    const text = `Hola Smith Bussines Solutions 2026, mi nombre es ${encodeURIComponent(
      name.trim()
    )} del negocio ${encodeURIComponent(businessName.trim() || 'Comercio')}. Deseo implementar Smith Solutions E-Commerce. Mi consulta: ${encodeURIComponent(
      message.trim() || 'Solicitud de demostración'
    )}`;
    setWhatsappHref(`https://wa.me/584220273766?text=${text}`);
    setIsSubmitted(true);
  };

  const inputClass =
    'w-full aurora-input rounded-xl p-2.5 placeholder:text-[#94A3B8]/60';

  return (
    <section id="contacto" className="py-16 lg:py-24 border-t border-[#22D3EE]/15 bg-[#0B0F1E]/55 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          <div className="lg:col-span-5 min-w-0 space-y-6">
            <div>
              <div className="text-xs font-mono font-semibold text-[#22D3EE] mb-2">{t.contact.eyebrow}</div>
              <h2 className="text-2xl sm:text-3xl font-semibold text-[#F1F5F9] tracking-tight font-display text-balance">
                {t.contact.title}
              </h2>
              <p className="mt-3 text-sm text-[#94A3B8] leading-relaxed">{t.contact.subtitle}</p>
            </div>

            <div className="space-y-3 text-sm">
              <a
                href="https://wa.me/584220273766?text=Hola%20Smith%20Bussines%20Solutions,%20deseo%20informaci%C3%B3n%20sobre%20Smith%20Solutions%20E-Commerce"
                target="_blank"
                rel="noopener noreferrer"
                className="aurora-card hover:border-[#34D399]/45 p-4 rounded-2xl flex items-center gap-3.5 group transition-all"
              >
                <div className="w-10 h-10 rounded-xl bg-[#0B0F1E]/75 border border-[#34D399]/25 text-[#34D399] flex items-center justify-center shrink-0">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-xs text-[#94A3B8] block">{t.contact.waCardTitle}</span>
                  <span className="font-mono font-semibold text-[#F1F5F9] group-hover:text-[#34D399] transition-colors tabular-nums">
                    +58 422 027 3766
                  </span>
                </div>
              </a>

              <a
                href="mailto:empresaalhadiqainvest@gmail.com?subject=Consulta%20Smith%20Solutions%20E-Commerce"
                className="aurora-card p-4 rounded-2xl flex items-center gap-3.5 group transition-all min-w-0"
              >
                <div className="w-10 h-10 rounded-xl bg-[#0B0F1E]/75 border border-[#22D3EE]/25 text-[#22D3EE] flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 overflow-hidden">
                  <span className="text-xs text-[#94A3B8] block">{t.contact.emailCardTitle}</span>
                  <span className="font-medium text-[#F1F5F9] group-hover:text-[#22D3EE] transition-colors truncate block">
                    empresaalhadiqainvest@gmail.com
                  </span>
                </div>
              </a>

              <div className="aurora-card p-4 rounded-2xl flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#0B0F1E]/75 border border-[#8B5CF6]/25 text-[#8B5CF6] flex items-center justify-center shrink-0">
                  <Shield className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-xs text-[#94A3B8] block">{t.contact.devCardTitle}</span>
                  <span className="font-semibold text-[#F1F5F9] break-words">Smith Bussines Solutions 2026</span>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 min-w-0 aurora-card cyber-bracket-panel rounded-2xl p-5 sm:p-8 shadow-2xl shadow-black/70">
            {isSubmitted ? (
              <div className="py-10 text-center space-y-4">
                <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-400/30 neon-glow-emerald">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-bold text-slate-50 font-display">
                  {t.contact.successTitle}
                </h3>
                <p className="text-sm text-slate-300/85 max-w-md mx-auto">{t.contact.successDesc}</p>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-cyan-300 bg-cyan-400/10 border border-cyan-400/25 rounded-lg px-3 py-1.5">
                  <Database className="w-3.5 h-3.5" />
                  <span>
                    {tr(
                      'Registro guardado en respaldo local offline',
                      'Request saved in local offline backup',
                      '请求已保存至本地离线备份'
                    )}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  {whatsappHref && (
                    <a
                      href={whatsappHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-lg text-xs font-bold inline-flex items-center gap-2"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>{tr('Abrir WhatsApp', 'Open WhatsApp', '打开 WhatsApp')}</span>
                    </a>
                  )}
                  <button
                    onClick={() => setIsSubmitted(false)}
                    className="px-5 py-2.5 bg-slate-900/80 hover:bg-slate-800 border border-cyan-400/25 text-slate-200 rounded-lg text-xs font-semibold"
                  >
                    {t.contact.successAgain}
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4 text-xs sm:text-sm">
                <div>
                  <h3 className="text-lg font-bold text-slate-50 font-display mb-1">
                    {t.contact.formTitle}
                  </h3>
                  <p className="text-xs text-slate-400">{t.contact.formSubtitle}</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block text-slate-300 font-medium mb-1.5">
                      {t.contact.nameLabel}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={t.contact.namePlaceholder}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 font-medium mb-1.5">
                      {t.contact.businessLabel}
                    </label>
                    <input
                      type="text"
                      placeholder={t.contact.businessPlaceholder}
                      value={businessName}
                      onChange={(e) => setBusinessName(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-slate-300 font-medium mb-1.5">
                      {t.contact.phoneLabel}
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="+58 412 000 0000"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className={`${inputClass} font-mono tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 font-medium mb-1.5">
                      {t.contact.cityLabel}
                    </label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder={t.contact.cityPlaceholder}
                      className={inputClass}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-300 font-medium mb-1.5">
                    {t.contact.messageLabel}
                  </label>
                  <textarea
                    rows={3}
                    placeholder={t.contact.messagePlaceholder}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className={inputClass}
                  />
                </div>

                {/* Invisible honeypot field for automated bots */}
                <div className="sr-only" aria-hidden="true">
                  <label htmlFor="contact-company-website">Company Website</label>
                  <input
                    id="contact-company-website"
                    name="companyWebsite"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={companyWebsiteTrap}
                    onChange={(e) => setCompanyWebsiteTrap(e.target.value)}
                  />
                </div>

                {/* Compact Human Verification Check */}
                <div className="flex flex-wrap items-center justify-between gap-3 bg-[#0B0F1E]/75 border border-[#22D3EE]/20 rounded-xl px-3.5 py-2.5">
                  <div className="flex items-center gap-2 text-xs text-[#F1F5F9]">
                    <ShieldCheck className="w-4 h-4 text-[#34D399] shrink-0" />
                    <span>
                      {tr('Verificación humana:', 'Human check:', '人机验证：')}{' '}
                      <strong className="font-mono text-[#22D3EE]">
                        {humanChallenge.prompt} = ?
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      required
                      aria-label={tr('Resultado de verificación humana', 'Human verification answer', '人机验证答案')}
                      placeholder="?"
                      value={humanAnswer}
                      onChange={(e) => setHumanAnswer(e.target.value)}
                      className="w-16 px-2.5 py-1.5 aurora-input rounded-lg text-xs font-mono text-center"
                    />
                    <button
                      type="button"
                      onClick={refreshHumanChallenge}
                      title={tr('Nuevo reto', 'New check', '更换验证题')}
                      className="p-1.5 rounded-lg aurora-btn-secondary text-[#94A3B8] hover:text-[#22D3EE]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {formError && (
                  <div className="flex items-center gap-2 text-xs text-[#FB7185] bg-[#FB7185]/12 border border-[#FB7185]/35 rounded-xl px-3 py-2">
                    <AlertCircle className="w-4 h-4 shrink-0 text-[#FB7185]" />
                    <span>{formError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  className="w-full py-3.5 aurora-btn-primary text-sm rounded-xl flex items-center justify-center gap-2 min-h-[44px]"
                >
                  <Send className="w-4 h-4" />
                  <span>{t.contact.submitBtn}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
