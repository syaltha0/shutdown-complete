// Genel bakış kart galerisi.
import type { homeCards as EnglishArea } from '../en/homeCards';

export const homeCards: typeof EnglishArea = {
  homeCards: {
    open: 'Aç', timeWeek: 'Bu hafta', note: 'Hızlı not', notePlaceholder: 'Gözünün önünde durmasını istediğin her şey…',
    routinesNone: 'Bugün için planlı rutin yok.', routinesDone: (n: number) => `Bugün ${n} rutin tamamlandı.`,
    billsPaid: 'ödendi', billsLeft: 'bu ay ödenecek', billsNone: 'Önümüzdeki 30 günde ödeme yok.',
    gradesNone: 'Ortalamalarını burada görmek için bir ders ekle.', timeFocus: (d: string) => `${d} odak`,
    nextDate: 'Sıradaki tarih', today: 'Bugün', daysLeft: (n: number) => `${n} gün`, nextDateNone: 'Önünde sınav ya da geri sayım yok.',
    metricChart: 'Metrik grafiği', metricAverage: (n: number) => `son ${n} günün ortalaması`, metricNone: 'Bu dönemde henüz kayıt yok.', metricNoMetrics: 'Burada grafiğini görmek için sayısal bir metrik ekle.',
  },
};
