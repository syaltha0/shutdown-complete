// Henüz bir şey eklenmemiş ekranlar: ne işe yaradıkları, başlama yolları ve yanlarındaki örneğin metinleri.
import type { firstUse as EnglishArea } from '../en/firstUse';

export const firstUse: typeof EnglishArea = {
  firstUse: {
    example: 'Örnek',
    bills: {
      title: 'Ödemelerini günü gelmeden gör',
      rent: 'Kira', power: 'Elektrik', internet: 'İnternet', music: 'Müzik aboneliği',
      starters: [
        { name: 'Kira', kind: 'bill' }, { name: 'Elektrik', kind: 'bill' }, { name: 'İnternet', kind: 'bill' },
        { name: 'Telefon', kind: 'bill' }, { name: 'Müzik aboneliği', kind: 'subscription' },
      ],
    },
    routines: { title: 'Aynı adımları her seferinde düşünme' },
    habits: { rows: ['20 sayfa oku', 'Yürüyüşe çık', 'Su iç'] },
    values: { title: 'Nasıl yaşamak istiyorsun?' },
    grades: {
      title: 'Kaç alman gerektiğini gör',
      course: 'İstatistik', midterm: 'Vize', project: 'Proje', final: 'Final',
      starters: [
        { name: 'Vize ve final', parts: [['Vize', 40], ['Final', 60]] },
        { name: 'Vize, proje ve final', parts: [['Vize', 30], ['Proje', 20], ['Final', 50]] },
        { name: 'Ödev ve final', parts: [['Ödev', 40], ['Final', 60]] },
      ],
    },
    time: {
      title: 'Saatlerinin nereye gittiğini gör', text: 'Rapor, günlerindeki zaman bloklarını toplar. Bir gün planladığında kendiliğinden dolar.',
      plan: 'Bugünü planla', projects: ['İstatistik', 'Tez', 'Ev'],
    },
    templates: {
      title: 'Sıradan bir günü bir kez planla', text: 'Bunlardan biriyle başlayıp değiştir ya da kendi gününü planlayıp Zaman blokları → Şablonlar bölümünden kaydet.',
      days: [
        { name: 'Okul günü', blocks: ['Dersler', 'Ders çalışma', 'Öğle yemeği', 'Dersler', 'Ödev'] },
        { name: 'İş günü', blocks: ['Odaklı iş', 'E-posta ve küçük işler', 'Öğle yemeği', 'Proje', 'Toplantılar'] },
      ],
      plan: 'Bugünü planla',
    },
    tasks: {
      title: 'Aklındakini buraya bırak', hint: 'Nasıl yazıldığını görmek için birini seç. Tarih, süre ve öncelik metinden anlaşılır.',
      starters: [['Rapor taslağı yarın 9', 'Gün ve saatle'], ['3. bölümü oku ~45dk', 'Tahmini süreyle'], ['Dişçiyi ara !1', 'Öncelikle']],
      report: 'Rapor taslağı', call: 'Dişçiyi ara', shop: 'Haftalık alışveriş', book: 'Kütüphane kitabını geri ver',
    },
    countdown: { sample: 'Matematik sınavı' },
    boards: { title: 'Büyük işi kartlara böl', text: 'Her iş bir kart olur, bitene kadar listeden listeye ilerler.', project: 'Tez', labels: ['Yazım', 'Araştırma', 'Görsel'], people: ['Deniz', 'Ece', 'Mert'], lists: [
      { name: 'Yapılacak', cards: ['Girişi yaz', 'Şekilleri çiz'] },
      { name: 'Yapılıyor', cards: ['Kaynakları topla', 'İkinci bölümün taslağını yaz'] },
      { name: 'Bitti', cards: ['Konuyu seç', 'Danışmanla görüş'] },
    ] },
  },
};
