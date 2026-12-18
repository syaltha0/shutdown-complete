// Genel bakış kart seçenekleri.
import type { homeOptions as EnglishArea } from '../en/homeOptions';

export const homeOptions: typeof EnglishArea = {
  homeOptions: {
    todayParts: { routines: 'Rutinler', grades: 'Girilecek notlar', metrics: 'Kaydedilecek metrikler', shutdown: 'Kapanış', inbox: 'Gelen kutusu' },
    title: 'Seçenekler', days: 'Gün', weeks: 'Hafta', show: 'Göster', metric: 'Metrik',
    sources: { grades: 'Değerlendirmeler', exams: 'Sınavlar', dates: 'Ayın tarihleri', countdown: 'Geri sayımlar', bills: 'Faturalar' },
  },
};
