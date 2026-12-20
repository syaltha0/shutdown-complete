// Yıllık plan ve niyetler.
import type { year as EnglishArea } from '../en/year';

export const year: typeof EnglishArea = {
  year: {
    heatmap: 'Odak takvimi', statistics: 'İstatistikler', quarters: 'Çeyrekler', sections: 'Yıl bölümleri',
    dayCount: count => `${count} gün`,
    focusedCount: count => `${count} odaklı gün`,
    through: date => `${date} itibarıyla`,
    openQuarter: 'Çeyreği aç', openMonth: 'Ayı aç', noGoalsYet: 'Henüz çeyrek hedefi yok',
    cues: { good: 'Somut bir sonuç ve ona ulaşmana yardımcı olan şey', change: 'İlk çeyrekte denemek istediğin bir değişiklik', less: 'Bırakmak istediğin bir taahhüt ya da alışkanlık' },
    less: 'Neyi daha az yapacağım?',
    intention: 'Yıl niyeti', addIntention: 'Yıl niyeti ekle', intentionHelp: ['Bu yılı senin için ne anlamlı kılar?', 'İlerlemeyi ne gösterirdi?'],
    intentionPh: 'Dönüp bakabileceğin bir iki cümle', save: 'Kaydet', cancel: 'Vazgeç',
    linkedGoals: count => `${count} çeyrek hedefi bağlı`,
    nextReview: date => `Sonraki gözden geçirme: ${date}`, reviewDate: 'Sonraki gözden geçirme', reviewDateFor: quarter => `${quarter} için sonraki gözden geçirme tarihi`,
    season: 'Dönem', seasons: { light: 'Hafif', normal: 'Normal', heavy: 'Yoğun', rest: 'Dinlenme' },
    seasonFor: quarter => `Dönem yoğunluğu, ${quarter}`,
    checkin: 'Değerlendir', checkinTitle: 'Çeyrek değerlendirmesi', checkinDone: date => `${date} tarihinde değerlendirildi`,
    checkinHelp: 'Her hedefi işaretle. Sen onaylayana kadar sonraki çeyreğe hiçbir şey eklenmez.',
    keep: 'Sürdür', changeGoal: 'Değiştir', drop: 'Bırak', nextStep: 'Sonraki adım (isteğe bağlı)', checkinCount: (count, quarter) =>
      count ? `${count} hedef eklenecek (${quarter})` : 'Hiçbir şey eklenmeyecek',
    confirm: 'Değerlendirmeyi onayla', skip: 'Şimdilik geç', goalChoice: goal => `${goal} için ne yapılsın?`,
    carry: 'Bitmemiş hedefleri devret', carryTitle: 'Bitmemiş hedefleri devret', carryHelp: year =>
      `${year} yılından kalan hedeflerden devretmek istediklerini seç. Hedefler ancak onayladığında kopyalanır.`,
    carryTo: 'Eklenecek çeyrek', carryFrom: quarter => `Kaynak: ${quarter}`, carryGoal: goal => `${goal} hedefini devret`, carryEdit: goal => `${goal} hedefini düzenle`,
    carryConfirm: count => `${count} hedefi devret`,
    carryTarget: 'Hedef çeyrek',
    topScope: 'Adlandırılmış odak oturumları', focusHistory: 'Odak geçmişi',
    keys: 'Günler arasında yukarı ve aşağı, haftalar arasında sağ ve sol oklarla gezin. Yılın başına gitmek için Home, sonuna gitmek için End tuşuna bas. Enter seçili günü açar.',
    headline: (month, subject) => subject
      ? `En çok odaklandığın ay ${month}, öne çıkan konun ise ${subject} oldu.`
      : `En çok odaklandığın ay ${month} oldu.`,
    baseline: (year, amount, days, shutdowns) =>
      `${year} yılının aynı dönemi · ${amount} derin odak · ${days} odaklı gün · ${shutdowns} kapanış`,
    planning: 'İleriye dönük plan',
    progress: (done, total) => `${done}/${total} hedef tamamlandı`, noGoals: 'Hedef yok', plan: 'Planla', monthly: 'Aylık derin iş', months: ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'], future: 'Henüz gelmedi', noRecord: 'Kayıt yok', legend: ['0', '<30 dk', '30–60 dk', '1–2 sa', '2+ sa'], title: 'Yıl', prev: 'Önceki yıl', next: 'Sonraki yıl', current: 'Bu yıl', heat: 'Derin iş', days: 'Odaklı gün', streak: 'En uzun odak serisi', shutdowns: 'Kapanış yapılan gün', top: 'En çok odaklandığın konular', review: 'Yıl değerlendirmesi', good: 'Bu yıl neyi iyi yaptım?', change: 'Gelecek yıl neyi değiştireceğim?', go: 'Yıla git', time: (n) => Math.floor(n / 60) + ' sa ' + (n % 60) + ' dk' },
};
