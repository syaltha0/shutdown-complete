// Aylık plan, hedefler ve tarihler.
import type { month as EnglishArea } from '../en/month';

export const month: typeof EnglishArea = {
  monthLayout: {
    goalDetails: 'Ayrıntılar', goalTools: 'Tüm hedeflerde koşullu plan ve ara not seçeneklerini göster',
    label: 'Ay düzeni', side: 'Yan panel', bottom: 'Alt şerit', weeks: 'Hafta planı', focus: 'Haftanın odağı', plan: 'Haftayı planla', details: 'Tarihler ve notlar', dates: 'Tarihler'
  },
  monthFinding: (goalsDone, goals, shutdowns, deep) =>
    [goals ? `${goalsDone}/${goals} hedef tamam` : '', `${shutdowns} kapanış`, `${deep} derin odak`].filter(Boolean).join(' · '),
  mustDeliverMonth: 'Bu ayın amacı',
  monthCarry: {
    offer: (month, n) => `${month} ayından ${n} madde`,
    title: (month) => `${month} ayında yarım kalanlar`,
    help: (month) => `Bu ay hâlâ önemli olanları seç. Seçmediklerin ${month} ayında kalır.`,
    confirm: (n) => `${n} maddeyi devral`,
    leave: 'Hepsini bırak',
    done: (n) => `${n} madde devralındı`,
    leftBehind: 'Maddeler geride bırakıldı',
  },
  monthGoals: 'Ay hedefleri',
  addMonthGoal: 'Bu aya hedef ekle',
  datesToRemember: 'Akılda tutulacak tarihler',
  monthDatesMore: (n: number) => `+${n} daha`,
  monthReminderCount: (n: number) => `${n} hatırlatma`,
  monthNotes: 'Ayın notları',
  monthNotesPh: 'Bu ay neyle ilgili, neyi korumalı, neyi bırakmalı',
  prevMonth: 'Önceki ay', nextMonth: 'Sonraki ay', thisMonth: 'Bu ay',
  monthCalendar: 'Ay görünümü',
  legendShutdown: 'Kapanış tamam', legendHabits: 'Yapılan alışkanlıklar', legendDate: 'Etkinlik, görev ya da tarih',
};
