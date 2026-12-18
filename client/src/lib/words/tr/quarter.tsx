// Çeyrek planı, hedefler ve kontrol noktaları.
import type { quarter as EnglishArea } from '../en/quarter';

export const quarter: typeof EnglishArea = {
  prevQuarter: 'Önceki çeyrek', nextQuarter: 'Sonraki çeyrek',
  thisQuarter: 'Bu çeyrek',
  quarterShort: (id) => id.replace('-Q', ' Ç'),

  quarterTitle: (q, y) => `${y}, ${q}. çeyrek`,
  weekOfN: (a, b) => `hafta ${a}/${b}`,
  goalsDone: (a, b) => ` · ${a}/${b} hedef tamamlandı`,
  goalProgress: (done, total, week, totalWeeks) =>
    week > 0 ? `Bağlı ${total} işten ${done}'ü bitti · ${totalWeeks} haftanın ${week}.'ü` : `Bağlı ${total} işten ${done}'ü bitti`,
  goalPaceLabel: (donePct, elapsedPct) => `%${donePct} bitti, dönemin %${elapsedPct}'i geçti`,
  ifThenAdd: 'Eğer… o zaman… planı ekle',
  ifThenPh: 'Eğer [engel], o zaman [adım]…',
  ifThenLabel: 'Eğer-o zaman planı',
  goalCheckpoints: {
    label: count => count ? `Ara notlar (${count})` : 'Ara notlar',
    add: 'Ara not ekle', date: 'Ara not tarihi', note: 'Ara not', edit: 'Düzenle', remove: 'Kaldır',
    editEntry: text => `Ara notu düzenle: ${text}`,
    recorded: (done, total) => `Not eklenirken bağlı ${total} işin ${done} tanesi tamamlanmıştı`,
  },
  seasonFor: 'Bu sezon ne için',
  goalsMeta: 'Haftaların planlandığı üç ila beş hedef',
  addGoal: 'Sezona bir hedef ekle',
  strategy: 'Strateji ve notlar',
  strategyPh: 'Büyük teslim tarihleri, her hedefe hizmet eden projeler, neye hayır denecek',
  theWeeks: 'Haftalar',
  nWeeks: (n) => `${n} hafta`,
  weekCol: 'Hafta', datesCol: 'Tarihler', planDoneCol: 'Plan', shutdownsCol: 'Kapanışlar',
  thisWeekSuffix: ' · bu hafta',
};
