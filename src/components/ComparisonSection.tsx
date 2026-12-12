import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export const ComparisonSection: React.FC = () => {
  const { t } = useLanguage();

  return (
    <section id="comparativa" className="py-16 lg:py-24 border-t border-[#22D3EE]/15 bg-[#0B0F1E]/60 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl mx-auto text-center mb-12">
          <div className="text-xs font-mono font-semibold text-[#22D3EE] mb-2">{t.comparison.eyebrow}</div>
          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-semibold text-[#F1F5F9] tracking-tight font-display text-balance">
            {t.comparison.title}
          </h2>
          <p className="mt-3 text-sm sm:text-base text-[#94A3B8]">{t.comparison.subtitle}</p>
        </div>

        <div className="max-w-5xl mx-auto w-full min-w-0 aurora-card cyber-bracket-panel rounded-2xl overflow-hidden shadow-2xl shadow-black/70">
          <div className="w-full overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-xs sm:text-sm">
              <thead className="bg-[#0B0F1E]/78 text-[#F1F5F9] font-semibold border-b border-[#22D3EE]/15">
                <tr>
                  <th className="py-4 px-5">{t.comparison.colFeature}</th>
                  <th className="py-4 px-4 text-center text-[#94A3B8]">{t.comparison.colExcel}</th>
                  <th className="py-4 px-4 text-center text-[#94A3B8]">{t.comparison.colGeneric}</th>
                  <th className="py-4 px-5 text-center text-[#22D3EE] bg-gradient-to-r from-[#22D3EE]/10 to-[#8B5CF6]/10 border-x border-[#22D3EE]/25 font-bold">
                    Smith Solutions E-Commerce
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#22D3EE]/10">
                {t.comparison.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-[#22D3EE]/[0.03] transition-colors">
                    <td className="py-4 px-5 font-medium text-[#F1F5F9]">{row.feature}</td>
                    <td className="py-4 px-4 text-center text-[#FB7185] font-mono tabular-nums">{row.excel}</td>
                    <td className="py-4 px-4 text-center text-[#94A3B8] font-mono tabular-nums">
                      {row.generic}
                    </td>
                    <td className="py-4 px-5 text-center text-[#34D399] bg-[#22D3EE]/[0.04] border-x border-[#22D3EE]/20 font-semibold">
                      <span className="inline-flex items-center justify-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399] shrink-0" />
                        <span>{row.smith}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
};
