-- aras_durum_senkronu
--
-- Aras Kargo durum senkronu (Aşama 2): kargo siparişleri Aras'ın "Kargo Son
-- Durum Sorgulama" servisinden okunan duruma göre kendiliğinden
-- "Kargolandı" / "Teslim edildi" olur. Bunun için üç ekleme, hiçbiri mevcut
-- bir şeyi silmez veya değiştirmez:
--
-- 1. transition_order_status_from: eski transition_order_status'un aynısı, tek
--    farkla — sipariş hâlâ beklenen durumdaysa yazar ("karşılaştır ve yaz").
--    Günlük senkron ile bir admin aynı anda aynı siparişe dokunursa, eski
--    yazıcı "Teslim edildi"yi geri "Kargolandı"ya çevirebiliyordu; bu yazıcı
--    durum değiştiyse hiçbir şey yazmaz ve false döner. Eski fonksiyon yerinde
--    kalır (yayın penceresinde eski kod onu çağırır); sonraki bir PR'da kalkar.
-- 2. service_role yetkileri: senkron, Vercel Cron'dan oturumsuz çalışır ve
--    servis anahtarıyla bağlanır. Bu projede yetkiler otomatik verilmediği için
--    gereken en dar yetkiler açıkça veriliyor (tekrar vermek zararsız).
-- 3. Kısmi indeks: senkronun her çalışmada sorduğu "Aras'a gönderilmiş, henüz
--    teslim edilmemiş siparişler" kümesi.

create function transition_order_status_from(
  p_order_id uuid,
  p_from_status order_status,
  p_to_status order_status,
  p_reason text,
  p_actor_id uuid
) returns boolean
language plpgsql
security invoker
set search_path = public
as $$
begin
  update orders
     set status = p_to_status,
         updated_at = now()
   where id = p_order_id
     and status = p_from_status;

  if not found then
    if not exists (select 1 from orders where id = p_order_id) then
      raise exception 'order % not found', p_order_id using errcode = 'P0002';
    end if;
    -- The order moved on since the caller read it: write nothing.
    return false;
  end if;

  insert into order_status_events (order_id, from_status, to_status, reason, actor_id)
  values (p_order_id, p_from_status, p_to_status, p_reason, p_actor_id);
  return true;
end;
$$;

comment on function transition_order_status_from(uuid, order_status, order_status, text, uuid) is
  'Compare-and-set order status transition + order_status_events row. Writes only if the order is still in p_from_status; returns false (no write) otherwise. The state-machine check lives in the TS reducer. Supersedes transition_order_status.';

revoke all on function transition_order_status_from(uuid, order_status, order_status, text, uuid) from public;
grant execute on function transition_order_status_from(uuid, order_status, order_status, text, uuid) to authenticated;
grant execute on function transition_order_status_from(uuid, order_status, order_status, text, uuid) to service_role;

-- Aras status sync (cron, no user session): read candidate orders and their
-- items (the transition path loads the full order), move the status, write
-- the status event. Nothing broader.
grant select, update on table public.orders to service_role;
grant select on table public.order_items to service_role;
grant insert on table public.order_status_events to service_role;

-- Sync candidates: sent to Aras and not yet delivered/cancelled. A handful of
-- rows out of the whole orders table, read once per sync run in id order
-- (keyset pagination), so a small partial index on id fits exactly.
create index orders_aras_sync_candidates_idx
  on orders (id)
  where aras_integration_code is not null
    and status in ('confirmed', 'shipped');
