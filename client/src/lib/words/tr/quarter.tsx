// Çeyrek planı, hedefler ve kontrol noktaları.
import type { quarter as EnglishArea } from '../en/quarter';

export const quarter: typeof EnglishArea = {
  prevQuarter: 'Önceki çeyrek', nextQuarter: 'Sonraki çeyrek',
  thisQuarter: 'Bu çeyrek',
  quarterShort: (id) => id.replace('-Q', ' Ç'),

  quarterTitle: (q, y) => `${y}, ${q}. çeyrek`,
  weekOfN: (a, b) => `hafta ${a}/${b}`,
  goalProgress: (done, total, week, totalWeeks) =>
    `Bağlı işlerde ilerleme: ${done}/${total}` + (week > 0 ? ` · ${totalWeeks} haftanın ${week}. haftası` : ''),
  goalPaceLabel: (donePct, elapsedPct) => `Tamamlanan işler: %${donePct}, geçen süre: %${elapsedPct}`,
  ifThenAdd: 'Koşullu plan ekle',
  ifThenPh: 'Eğer [engel], o zaman [adım]…',
  ifThenLabel: 'Eğer-o zaman planı',
  goalCheckpoints: {
    label: count => count ? `Ara notlar (${count})` : 'Ara notlar',
    add: 'Ara not ekle', date: 'Ara not tarihi', note: 'Ara not', edit: 'Düzenle', remove: 'Kaldır',
    editEntry: text => `Ara notu düzenle: ${text}`,
    recorded: (done, total) => `Not eklendiğinde bağlı ${total} işin ${done} tanesi tamamlanmıştı`,
  },
  seasonFor: 'Çeyrek hedefleri',
  goalsMeta: 'Bu çeyrek için üç ila beş hedef seç',
  addGoal: 'Hedef ekle',
  strategy: 'Strateji ve notlar',
  strategyPh: 'Önemli tarihler, öncelikli projeler ve bu çeyrekte erteleyeceklerin…',
  quarterSummary: 'Dönem özeti', quarterTotal: 'Toplam',
  quarterByMonth: 'Aylara göre', quarterByWeekday: 'Haftanın günleri', quarterWeekday: 'Gün', quarterAverage: 'Günlük ortalama',
  quarterAverageHint: 'Odak kaydı olmayan günler de ortalamaya dâhil. Kayıtları görmek için bir gün seç.',
  quarterRecordedDays: (active, elapsed) => `${elapsed} günün ${active} tanesinde odak kaydı var.`,
  quarterNoFocus: 'Bu dönemde henüz odak kaydı yok.',
  quarterTime: (days) => days < 0 ? 'Çeyrek sona erdi' : days === 0 ? 'Son gün' : `${days} gün kaldı`,
  quarterStarts: (days) => `${days} gün sonra başlıyor`,
  quarterPlan: 'Haftayı planla', quarterPreview: (week) => `${week} planı`,
  quarterLoadError: 'Haftalık veriler yüklenemedi.',
  theWeeks: 'Haftalar',
  weekCol: 'Hafta', datesCol: 'Tarihler', planDoneCol: 'Plan', shutdownsCol: 'Kapanışlar',
  thisWeekSuffix: ' · bu hafta',
};
