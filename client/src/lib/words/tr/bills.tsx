// Faturalar, ödemeler ve son tarihler.
import type { bills as EnglishArea } from '../en/bills';

export const bills: typeof EnglishArea = {
  bills: {
    morningPush: { one: 'Bugün ödenecek bir fatura var.', many: 'Bugün ödenecek {n} fatura var.' },
    title: 'Faturalar ve abonelikler', empty: 'Düzenli ödediğin bir fatura ya da aboneliği ekle; ne zaman ne ödeyeceğini buradan takip et.',
    add: 'Ekle', addFirst: 'İlk faturanı ekle', addBill: 'Fatura ekle', editBill: 'Faturayı düzenle',
    remaining: 'Bu ay kalan ödeme', paidMonth: 'Bu ay ödenen',
    monthlySubscriptions: 'Aylık abonelik gideri', yearly: 'Tahmini yıllık toplam',
    thisMonth: 'Bu ay', monthSchedule: 'Aylık ödeme takvimi', previousMonth: 'Önceki ay', nextMonth: 'Sonraki ay',
    upcoming: 'Önümüzdeki 30 gün', all: 'Tüm faturalar', noMonth: 'Bu ay ödenecek fatura yok.', noUpcoming: 'Önümüzdeki 30 gün içinde ödeme yok.',
    monthView: 'Aylık', unpaidOnly: 'Yalnız ödenmeyenler', pending: 'Bekliyor', allPaid: 'Bu dönemdeki tüm ödemeler tamamlandı.',
    balance: amount => `Kalan: ${amount}`,
    nextPayment: (date, name, amount) => `Sıradaki ödeme: ${date} · ${name} · ${amount}`,
    dueInDays: days => days < 0 ? `${-days} gün gecikti` : days === 0 ? 'Bugün' : days === 1 ? 'Yarın' : `${days} gün sonra`,
    monthSummary: (amount: string, paid: number, count: number) => `Toplam ${amount} · ${count} faturadan ${paid} tanesi ödendi`,
    paid: 'Ödendi', paidFor: (name: string, date: string) => `Ödendi: ${name}, ${date}`,
    markPaid: 'Ödendi işaretle', markPaidFor: (name: string, date: string) => `Ödendi işaretle: ${name}, ${date}`,
    autopay: 'Otomatik ödeme', autopaid: 'Otomatik ödendi', overdue: 'Gecikmiş ödemeler',
    historyLimit: 'Ödeme geçmişi 18 ay saklanır.',
    name: 'Ad', nameRequired: 'Bir ad gir.', amount: (code: string) => `Tutar (${code})`,
    invalidAmount: 'Geçerli bir tutar gir (ör. 12,50).',
    kind: 'Tür', kinds: { bill: 'Fatura', subscription: 'Abonelik' },
    cycle: 'Sıklık', cycles: { weekly: 'Her hafta', monthly: 'Her ay', quarterly: 'Üç ayda bir', yearly: 'Her yıl' },
    nextDue: 'Bir sonraki ödeme tarihi', endsOn: 'Bitiş tarihi (isteğe bağlı)', note: 'Not (isteğe bağlı)',
    currency: 'Para birimi', currencyHelp: 'Bütün tutarlar bu para biriminde gösterilir.',
    save: 'Kaydet', edit: 'Düzenle', archive: 'Arşivle', restore: 'Arşivden çıkar', archived: 'Arşivlendi', ended: 'Sona erdi',
    delete: 'Sil', deleteQuestion: 'Bu fatura silinsin mi?', deleteMessage: (name: string) => `${name} ve ödeme geçmişi silinecek.`,
    actionFor: (action: string, name: string) => `${action}: ${name}`,
    loadError: 'Faturalar yüklenemedi.',
  },
};
