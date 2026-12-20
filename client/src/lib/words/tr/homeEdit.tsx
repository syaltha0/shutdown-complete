// Genel bakış yerleşimi düzenleyicisi.
import type { homeEdit as EnglishArea } from '../en/homeEdit';

export const homeEdit: typeof EnglishArea = {
  homeEdit: {
    customize: 'Özelleştir', toolbar: 'Genel bakışı özelleştir', addCards: 'Kart ekle', done: 'Bitti', reset: 'Sıfırla',
    show: 'Göster', add: 'Ekle', hide: 'Kartı gizle', shown: 'Gösteriliyor', disabled: 'Bu kartı göstermek için Ayarlar bölümünde Alışkanlıklar özelliğini aç.', disabledFeature: (name: string) => `Bu kartı göstermek için Kişiselleştir bölümünde ${name} özelliğini aç.`,
    future: 'Bu düzen daha yeni bir sürümde kaydedilmiş. Düzenlemek için uygulamayı güncelle.',
    empty: 'Genel bakışta görünecek kartları seç.', full: 'Bu düzende daha fazla kart için yer yok.',
    editCard: (title: string) => `${title} kartını düzenle`, moveCard: (title: string) => `${title} kartını taşı`,
    order: 'Sıra',
    editingTitle: 'Genel bakışı düzenliyorsun', editingHint: 'Kartı üst kenarındaki tutamaçtan sürükle. Boyutunu ve seçeneklerini değiştirmek için menüsünü aç.',
    earlier: 'Öne taşı', later: 'Geriye taşı', size: 'Kart boyutu',
    sizes: { small: 'Küçük', medium: 'Orta', wide: 'Geniş', tall: 'Uzun' },
    position: (title: string, position: number, count: number, size: string) => `${title}, ${count} karttan ${position}. sırada, ${size}`,
    moveHelp: 'Kartı almak veya bırakmak için Boşluk tuşuna, taşımak için ok tuşlarına, vazgeçmek için Esc tuşuna bas.',
    pickedUp: 'Kart alındı.', dropped: 'Kart bırakıldı.', moveCancelled: 'Taşıma iptal edildi.',
    changed: 'Düzenleme sırasında Genel bakış düzeni başka bir yerde değişti.', loadLatest: 'Güncel düzeni yükle', replace: 'Kendi düzenimi kaydet',
    discard: 'Değişiklikler kaydedilmedi', unsaved: 'Çıkarsan genel bakışta yaptığın değişiklikler kaybolacak.', discardAction: 'Değişiklikleri at', keepEditing: 'Düzenlemeye dön',
    restoreLayout: 'Düzeni geri yükle', restoreNote: 'Notu geri yükle',
    restoreLayoutAsk: 'Mevcut düzen taslaktaki düzenle değiştirilsin mi?',
    restoreNoteAsk: 'Mevcut not taslaktaki notla değiştirilsin mi?',
    titles: { hello: 'Karşılama' },
    descriptions: {
      hello: 'Bugünün özeti ve sıradaki iş.', habits: 'Alışkanlık kayıtları ve son durum.',
      timeline: 'Gün içinde planlanan zaman blokları.', today: 'Bugünün görevleri ve bakman gereken diğer işler.',
      focus: 'Kaydettiğin odak süresi ve sıradaki odak bloğu.', streak: 'Son gün kapanışları ve devam eden serin.',
      ahead: 'Önümüzdeki iki haftanın önemli tarihleri ve planları.', recent: 'Günlük odak süreleri ve gün kapanışları.',
      weeks: 'Son haftaların odak geçmişi.',
      routines: 'Bugün başlayabileceğin planlı rutinler.', bills: 'Bu ay ödenecekler ve sıradaki ödeme.',
      grades: 'Genel ortalaman ve derslere göre notların.', timeWeek: 'Bu hafta zamanını nasıl kullandığın.', note: 'Gözünün önünde tuttuğun bir not.',
      nextDate: 'Sıradaki sınavına ya da geri sayımına kalan gün.', metricChart: 'Bir metriğin son iki haftadaki veya son aydaki değişimi.',
    },
  },
};
