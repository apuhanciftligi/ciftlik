-- kart_odeme_hatasi_bildirimi
--
-- Admin zil bildirimine yeni bir tür: 'card_payment_failed'. PayTR "ödeme
-- başarısız" bildirimi gönderdiğinde (banka reddi, 3D Secure yarıda kaldı,
-- müşteri sayfadan ayrıldı) admin anında haberdar olsun ve müşteriyi
-- arayabilsin. Bu bilgi şimdiye kadar yalnızca audit_log'da kalıyordu.
--
-- Geriye dönük uyumlu: iki CHECK yalnızca GENİŞLETİLİYOR. Eski kodun yazdığı
-- her satır (order_created / recurring_request / reminder_due) yeni
-- kısıtlamaları da sağlar; yeni tür, order_created gibi bir siparişe bağlıdır.
-- Aynı drop+add kalıbı 20261010221830_takvim_ve_animsaticilar.sql'de var.

alter table notifications drop constraint notifications_type_check;
alter table notifications add constraint notifications_type_check
  check (type in ('order_created', 'recurring_request', 'reminder_due', 'card_payment_failed'));

alter table notifications drop constraint notifications_entity_matches_type;
alter table notifications add constraint notifications_entity_matches_type check (
  (type in ('order_created', 'card_payment_failed')
    and order_id is not null and recurring_template_id is null and reminder_id is null) or
  (type = 'recurring_request' and recurring_template_id is not null and order_id is null and reminder_id is null) or
  (type = 'reminder_due' and reminder_id is not null and order_id is null and recurring_template_id is null)
);
