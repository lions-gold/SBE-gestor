import React, { useState } from 'react';
import { Debtor } from '../types';
import {
  MessageCircle,
  Plus,
  DollarSign,
  Phone,
  Search,
  X,
  History,
} from 'lucide-react';
import {
  getCaracasDateString,
  normalizeVenezuelanPhone,
} from '../utils/venezuelaTime';
import { useSubsectionTranslation } from './LanguageSettings';

interface FiadosModuleProps {
  debtors: Debtor[];
  exchangeRate: number;
  onAddDebtor: (debtor: Omit<Debtor, 'id' | 'history'>) => void;
  onRecordPayment: (debtorId: string, amountUSD: number, description: string) => void;
}

export const FiadosModule: React.FC<FiadosModuleProps> = ({
  debtors,
  exchangeRate,
  onAddDebtor,
  onRecordPayment,
}) => {
  const { tr } = useSubsectionTranslation('warehouse');
  const [searchTerm, setSearchTerm] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedDebtorForPayment, setSelectedDebtorForPayment] = useState<Debtor | null>(null);
  const [paymentAmountUSD, setPaymentAmountUSD] = useState('');
  const [paymentDesc, setPaymentDesc] = useState('');
  const [historyModalDebtor, setHistoryModalDebtor] = useState<Debtor | null>(null);

  // New debtor form
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('58414');
  const [newBalance, setNewBalance] = useState('45.00');
  const [newNotes, setNewNotes] = useState('');

  const filteredDebtors = debtors.filter(
    (d) =>
      d.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      d.phone.includes(searchTerm)
  );

  const totalOwedUSD = debtors.reduce((acc, d) => acc + d.balanceUSD, 0);
  const totalOwedBs = totalOwedUSD * exchangeRate;

  const handleCreateDebtor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    onAddDebtor({
      name: newName.trim(),
      phone: normalizeVenezuelanPhone(newPhone) || newPhone.replace(/\D/g, ''),
      balanceUSD: parseFloat(newBalance) || 0,
      lastPurchaseDate: getCaracasDateString(),
      notes: newNotes.trim() || tr('Cliente de confianza', 'Trusted customer', '信用客户'),
    });

    setNewName('');
    setNewNotes('');
    setShowAddModal(false);
  };

  const handleApplyPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDebtorForPayment) return;
    const amount = parseFloat(paymentAmountUSD);
    if (isNaN(amount) || amount <= 0) return;

    const resolvedDesc =
      paymentDesc.trim() ||
      tr('Abono en efectivo / caja', 'Cash / counter payment', '柜台现金还款');
    onRecordPayment(selectedDebtorForPayment.id, amount, resolvedDesc);
    setSelectedDebtorForPayment(null);
    setPaymentAmountUSD('');
    setPaymentDesc('');
  };

  const generateWhatsAppLink = (debtor: Debtor) => {
    const amountBs = debtor.balanceUSD * exchangeRate;
    const msgText = tr(
      `*ESTADO DE CUENTA / RECORDATORIO DE PAGO*\nEstimado/a *${debtor.name}*, reciba un cordial saludo.\n\nLe contactamos para recordarle su saldo pendiente de *$${debtor.balanceUSD.toFixed(2)} USD* (equivalente a *${amountBs.toLocaleString('es-VE', { minimumFractionDigits: 2 })} Bs.* a la tasa oficial del día).\n\n*Métodos disponibles:*\n• Pago Móvil\n• Efectivo (USD / Bs.)\n• Zelle / Punto de Venta en local\n\nQuedamos a su entera disposición. ¡Muchas gracias!\n_Smith Solutions E-Commerce_`,
      `*ACCOUNT STATEMENT / PAYMENT REMINDER*\nDear *${debtor.name}*,\n\nThis is a friendly reminder regarding your pending balance of *$${debtor.balanceUSD.toFixed(2)} USD* (equivalent to *${amountBs.toLocaleString('es-VE', { minimumFractionDigits: 2 })} Bs.* at today's official rate).\n\n*Accepted methods:*\n• Pago Móvil\n• Cash (USD / Bs.)\n• Zelle / In-store POS\n\nThank you for your business!\n_Smith Solutions E-Commerce_`,
      `*账户对账 / 付款提醒*\n尊敬的 *${debtor.name}*，您好：\n\n提醒您当前尚有待结余款 *$${debtor.balanceUSD.toFixed(2)} USD*（按今日官方汇率折合 *${amountBs.toLocaleString('es-VE', { minimumFractionDigits: 2 })} Bs.*）。\n\n*支持付款方式：*\n• Pago Móvil 移动转账\n• 现金 (USD / Bs.)\n• Zelle / 门店 POS 刷卡\n\n感谢您的支持，祝商祺！\n_Smith Solutions E-Commerce_`
    );
    const cleanPhone = normalizeVenezuelanPhone(debtor.phone);
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msgText)}`;
  };

  return (
    <div className="space-y-6">
      {/* Top summary cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="aurora-card p-4 rounded-2xl">
          <span className="text-xs text-[#94A3B8] block mb-1">
            {tr('Total Cuentas por Cobrar', 'Total Accounts Receivable', '应收账款总额')}
          </span>
          <div className="text-xl font-semibold font-mono text-[#22D3EE] tabular-nums">
            ${totalOwedUSD.toFixed(2)} USD
          </div>
          <span className="text-xs text-[#94A3B8] font-mono tabular-nums">
            ≈ {totalOwedBs.toLocaleString('es-VE', { minimumFractionDigits: 2 })} Bs.
          </span>
        </div>

        <div className="aurora-card p-4 rounded-2xl">
          <span className="text-xs text-[#94A3B8] block mb-1">
            {tr('Clientes Deudores', 'Receivable Accounts', '赊账客户数')}
          </span>
          <div className="text-xl font-semibold font-mono text-[#F1F5F9] tabular-nums">
            {debtors.length}{' '}
            <span className="text-xs font-normal text-[#94A3B8]">
              {tr('personas registradas', 'registered accounts', '位已登记客户')}
            </span>
          </div>
          <span className="text-xs text-[#22D3EE]/85">
            {tr('Libreta digital 100% sincronizada', '100% synced digital ledger', '100% 云端同步数字账本')}
          </span>
        </div>

        <div className="aurora-card p-4 rounded-2xl">
          <span className="text-xs text-[#94A3B8] block mb-1">
            {tr('Cobranza Automatizada', 'Automated Collections', '自动催收提醒')}
          </span>
          <div className="flex items-center gap-1.5 text-[#34D399] font-semibold text-sm">
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span>{tr('Recordatorios WhatsApp', 'WhatsApp Reminders', 'WhatsApp 一键提醒')}</span>
          </div>
          <span className="text-xs text-[#94A3B8] block mt-1">
            {tr('Notificaciones preformateadas en 1 clic', 'Pre-formatted reminders in 1 click', '一键生成标准双币对账消息')}
          </span>
        </div>
      </div>

      {/* Search and Add */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#22D3EE]/75 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder={tr(
              'Buscar por nombre de cliente o teléfono...',
              'Search by customer name or phone...',
              '按客户姓名或电话搜索...'
            )}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full aurora-input rounded-xl pl-9 pr-4 py-2.5 text-sm"
          />
        </div>

        <button
          onClick={() => setShowAddModal(true)}
          className="px-4 py-2.5 aurora-btn-primary text-sm rounded-xl flex items-center justify-center gap-2 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>{tr('Anotar Nuevo Fiado', 'Add Credit Account', '新增赊账记录')}</span>
        </button>
      </div>

      {/* Debtors List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredDebtors.length === 0 ? (
          <div className="col-span-full py-12 text-center text-[#94A3B8] text-sm aurora-card rounded-2xl">
            {tr(
              'No hay clientes con saldos pendientes con ese filtro.',
              'No customers with pending balances match that filter.',
              '没有符合筛选条件的待收款客户。'
            )}
          </div>
        ) : (
          filteredDebtors.map((debtor) => {
            const amountBs = debtor.balanceUSD * exchangeRate;
            return (
              <div
                key={debtor.id}
                className="aurora-card rounded-2xl p-4 flex flex-col justify-between space-y-3"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <h4 className="font-semibold text-[#F1F5F9] text-sm line-clamp-1 font-display">
                      {debtor.name}
                    </h4>
                    <span className="font-mono text-xs text-[#94A3B8] flex items-center gap-1 shrink-0">
                      <Phone className="w-3 h-3 text-[#22D3EE]/80" />
                      +{debtor.phone}
                    </span>
                  </div>

                  <p className="text-xs text-[#94A3B8] line-clamp-2 italic mb-3">
                    &quot;{debtor.notes}&quot;
                  </p>

                  <div className="bg-[#0B0F1E]/75 p-2.5 rounded-xl border border-[#22D3EE]/15 flex items-baseline justify-between">
                    <div>
                      <span className="text-[10px] text-[#94A3B8] uppercase tracking-wider block">
                        {tr('Saldo Pendiente', 'Pending Balance', '待付余额')}
                      </span>
                      <span className="font-mono font-bold text-lg text-[#FB7185] tabular-nums">
                        ${debtor.balanceUSD.toFixed(2)} USD
                      </span>
                    </div>
                    <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
                      {amountBs.toLocaleString('es-VE', { minimumFractionDigits: 2 })} Bs.
                    </span>
                  </div>
                </div>

                <div className="space-y-2 pt-1 border-t border-[#22D3EE]/12">
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
                    <span>{tr('Último movimiento:', 'Last activity:', '最近交易：')}</span>
                    <span className="font-mono">{debtor.lastPurchaseDate}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <a
                      href={generateWhatsAppLink(debtor)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-1.5 px-2 bg-[#34D399]/18 hover:bg-[#34D399]/28 border border-[#34D399]/35 text-[#34D399] rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors"
                      title={tr(
                        'Enviar recordatorio automático por WhatsApp',
                        'Send automated WhatsApp reminder',
                        '通过 WhatsApp 发送自动催收提醒'
                      )}
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{tr('Cobrar', 'Collect', '催收')}</span>
                    </a>

                    <button
                      onClick={() => setSelectedDebtorForPayment(debtor)}
                      className="py-1.5 px-2 aurora-btn-secondary font-medium text-xs flex items-center justify-center gap-1 rounded-xl"
                    >
                      <DollarSign className="w-3.5 h-3.5 shrink-0 text-[#22D3EE]" />
                      <span>{tr('Abonar', 'Pay', '还款')}</span>
                    </button>
                  </div>

                  <button
                    onClick={() => setHistoryModalDebtor(debtor)}
                    className="w-full text-center text-[11px] text-[#94A3B8] hover:text-[#22D3EE] flex items-center justify-center gap-1 py-1 transition-colors"
                  >
                    <History className="w-3 h-3" />
                    <span>{tr('Ver historial de cuentas', 'View account history', '查看账户明细')}</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Record Payment / Abono Modal */}
      {selectedDebtorForPayment && (
        <div className="fixed inset-0 z-[70] bg-[#0B0F1E]/84 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 safe-area-bottom">
          <div className="aurora-glass-deep border-t sm:border border-[#22D3EE]/25 rounded-t-3xl sm:rounded-2xl max-w-sm w-full p-5 shadow-2xl space-y-4 text-xs max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#22D3EE]/15 pb-3">
              <div>
                <h3 className="font-semibold text-[#F1F5F9] text-base font-display">
                  {tr('Registrar Abono', 'Record Installment', '登记还款')}
                </h3>
                <span className="text-[#22D3EE] text-xs">{selectedDebtorForPayment.name}</span>
              </div>
              <button
                onClick={() => setSelectedDebtorForPayment(null)}
                className="text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#0B0F1E]/75 p-2.5 rounded-xl border border-[#22D3EE]/15 flex justify-between">
              <span className="text-[#94A3B8]">{tr('Deuda actual:', 'Current balance:', '当前欠款：')}</span>
              <span className="font-mono font-bold text-[#FB7185]">
                ${selectedDebtorForPayment.balanceUSD.toFixed(2)} USD
              </span>
            </div>

            <form onSubmit={handleApplyPayment} className="space-y-3">
              <div>
                <label className="block text-[#F1F5F9] font-medium mb-1">
                  {tr('Monto del Abono (USD)', 'Payment Amount (USD)', '还款金额 (USD)')}
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  placeholder="0.00"
                  value={paymentAmountUSD}
                  onChange={(e) => setPaymentAmountUSD(e.target.value)}
                  className="w-full aurora-input rounded-xl p-2.5 font-mono text-sm"
                />
                {paymentAmountUSD && (
                  <span className="text-[11px] text-[#94A3B8] font-mono mt-1 block">
                    {tr('Equivale a', 'Equals', '约合')}{' '}
                    {(parseFloat(paymentAmountUSD) * exchangeRate).toLocaleString('es-VE', {
                      minimumFractionDigits: 2,
                    })}{' '}
                    Bs.
                  </span>
                )}
              </div>

              <div>
                <label className="block text-[#F1F5F9] font-medium mb-1">
                  {tr('Detalle / Método del Abono', 'Payment Method / Note', '付款方式 / 备注')}
                </label>
                <input
                  type="text"
                  value={paymentDesc}
                  onChange={(e) => setPaymentDesc(e.target.value)}
                  placeholder={tr(
                    'Ej: Pago Móvil Banesco / Efectivo en barra',
                    'e.g. Pago Móvil / Cash at counter',
                    '例如：Pago Móvil / 柜台现金'
                  )}
                  className="w-full aurora-input rounded-xl p-2.5"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#22D3EE]/15">
                <button
                  type="button"
                  onClick={() => setSelectedDebtorForPayment(null)}
                  className="px-3.5 py-2 rounded-xl aurora-btn-secondary"
                >
                  {tr('Cancelar', 'Cancel', '取消')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#34D399] hover:bg-[#34D399]/90 text-[#070B16] font-semibold"
                >
                  {tr('Confirmar Abono', 'Confirm Payment', '确认收款')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Debtor Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-[70] bg-[#0B0F1E]/84 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 safe-area-bottom">
          <div className="aurora-glass-deep border-t sm:border border-[#22D3EE]/25 rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4 text-xs max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#22D3EE]/15 pb-3">
              <h3 className="font-semibold text-[#F1F5F9] text-base font-display">
                {tr('Anotar Cuenta Fiada en Libreta', 'Add Credit Account to Ledger', '新增客户赊账')}
              </h3>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateDebtor} className="space-y-3">
              <div>
                <label className="block text-[#F1F5F9] font-medium mb-1">
                  {tr('Nombre Completo o Negocio', 'Full Name or Business', '姓名或商铺名称')}
                </label>
                <input
                  type="text"
                  required
                  placeholder={tr('Ej: Rafael Peña (Taller Mecánico)', 'e.g. John Doe (Auto Shop)', '例如：张三（汽修店）')}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full aurora-input rounded-xl p-2.5"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#F1F5F9] font-medium mb-1">
                    {tr('WhatsApp / Celular (Venezuela)', 'WhatsApp / Mobile', 'WhatsApp / 手机号')}
                  </label>
                  <input
                    type="tel"
                    inputMode="tel"
                    required
                    placeholder="0414-1234567"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    className="w-full aurora-input rounded-xl p-2.5 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#F1F5F9] font-medium mb-1">
                    {tr('Monto Inicial Fiado (USD)', 'Initial Credit Balance (USD)', '初始赊账金额 (USD)')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={newBalance}
                    onChange={(e) => setNewBalance(e.target.value)}
                    className="w-full aurora-input rounded-xl p-2.5 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[#F1F5F9] font-medium mb-1">
                  {tr('Observaciones / Concepto de Compra', 'Notes / Purchase Details', '备注 / 赊账明细')}
                </label>
                <textarea
                  rows={2}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder={tr(
                    'Ej: Llevó 2 cajas de cerveza y 1 botella de ron...',
                    'e.g. Took 2 cases and 1 reserve bottle...',
                    '例如：取货 2 箱商品，约定周五结算'
                  )}
                  className="w-full aurora-input rounded-xl p-2.5"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#22D3EE]/15">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3.5 py-2 rounded-xl aurora-btn-secondary"
                >
                  {tr('Cancelar', 'Cancel', '取消')}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl aurora-btn-primary"
                >
                  {tr('Guardar en Libreta', 'Save to Ledger', '保存至账本')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* History Modal */}
      {historyModalDebtor && (
        <div className="fixed inset-0 z-[70] bg-[#0B0F1E]/84 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4 safe-area-bottom">
          <div className="aurora-glass-deep border-t sm:border border-[#22D3EE]/25 rounded-t-3xl sm:rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 text-xs max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#22D3EE]/15 pb-2">
              <div>
                <h3 className="font-semibold text-[#F1F5F9] text-sm font-display">
                  {tr('Historial de Cuenta', 'Account History', '往来账目记录')}
                </h3>
                <span className="text-[#22D3EE]">{historyModalDebtor.name}</span>
              </div>
              <button
                onClick={() => setHistoryModalDebtor(null)}
                className="text-[#94A3B8] hover:text-[#F1F5F9]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {historyModalDebtor.history.map((h, i) => (
                <div
                  key={i}
                  className="bg-[#0B0F1E]/75 p-2.5 rounded-xl border border-[#22D3EE]/15 flex items-center justify-between"
                >
                  <div>
                    <span className="text-[#F1F5F9] font-medium block">{h.description}</span>
                    <span className="text-[10px] text-[#94A3B8] font-mono">{h.date}</span>
                  </div>
                  <span
                    className={`font-mono font-bold ${
                      h.type === 'cargo' ? 'text-[#FB7185]' : 'text-[#34D399]'
                    }`}
                  >
                    {h.type === 'cargo' ? '+' : '-'}${h.amountUSD.toFixed(2)}
                  </span>
                </div>
              ))}
            </div>

            <button
              onClick={() => setHistoryModalDebtor(null)}
              className="w-full py-2 aurora-btn-secondary rounded-xl"
            >
              {tr('Cerrar', 'Close', '关闭')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
