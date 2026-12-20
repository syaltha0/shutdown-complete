// Genel bakış kart seçenekleri.
import type { homeOptions as EnglishArea } from '../en/homeOptions';

export const homeOptions: typeof EnglishArea = {
  homeOptions: {
    todayParts: { routines: 'Rutinler', grades: 'Girilecek notlar', metrics: 'Kaydedilecek metrikler', shutdown: 'Kapanış', inbox: 'Gelen kutusu' },
    title: 'Seçenekler', days: 'Gün', weeks: 'Hafta', show: 'Göster', metric: 'Metrik',
    sources: { grades: 'Değerlendirmeler', exams: 'Sınavlar', dates: 'Ayın tarihleri', countdown: 'Geri sayımlar', bills: 'Faturalar' },
    look: 'Görünüm', measure: 'Ölçü', hours: 'Saatler', count: 'Kaç tane',
    hello: { next: 'Sıradakiler', week: 'Bu hafta', summary: 'Gün özeti' },
    timeline: { work: 'Mesai', now: 'Şimdi civarı', day: 'Bütün gün' },
    focus: { ring: 'Halka', number: 'Sayı', next: 'Sıradaki derin blok', sessions: 'Oturumlar' },
    streak: { days: 'Gün kareleri', stats: 'Bu ay ve en iyi seri', action: 'Kapanış bağlantısı' },
    recent: { focus: 'Odak', tasks: 'Biten görevler', bars: 'Çubuk', list: 'Liste' },
    weeksLook: { heat: 'Isı haritası', bars: 'Haftalık çubuklar' },
    habits: { week: 'Son yedi gün', run: 'Seriler', due: 'Yalnız bugünküler' },
    bills: { list: 'Yaklaşanlar', total: 'Bu ay' },
    grades: { courses: 'Dersler', upcoming: 'Yaklaşanlar' },
    weekBars: (total: string, best: string) => `En iyi hafta ${best} · ortalama ${total}`,
    tasksDone: (n: number) => `${n} görev`,
  },
};
