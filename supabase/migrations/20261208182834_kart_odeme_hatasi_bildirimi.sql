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

-- Bir sipariş için en fazla BİR okunmamış kart hatası bildirimi. Müşteri birkaç
-- kart denerse PayTR her deneme için ayrı "başarısız" bildirimi gönderir; canlıda
-- aynı siparişe ait iki bildirim aynı saniyede geldi. Uygulamada "önce bak sonra
-- yaz" bu yarışı kaçırır, bu index kaçırmaz: ikinci insert 23505 alır ve kod onu
-- "zaten bildirildi" sayar. Admin okuyunca yeni bir hata tekrar bildirilir.
-- Tabloda bu türden hiç satır yok, yani index oluşturma mevcut veriyle çakışamaz.
create unique index notifications_card_failed_unread_uniq
  on notifications (order_id)
  where type = 'card_payment_failed' and read_at is null;
