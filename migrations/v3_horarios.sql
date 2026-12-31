-- Horario de pedidos en línea: martes a domingo de 11:30 a. m. a 11:00 p. m., lunes cerrado.
-- EJECUTAR SOLO EL DÍA DE LA APERTURA: hasta entonces los siete días están cerrados. Se puede repetir; después se cambia en la aplicación.

begin;

insert into public.online_ordering_schedules as h (day_of_week, start_time, end_time, closed)
select d, '11:30', '23:00', d = 'monday' from unnest(array['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']) d
on conflict (day_of_week) do update set start_time = excluded.start_time, end_time = excluded.end_time, closed = excluded.closed, updated_at = now();

commit;

select day_of_week, start_time, end_time, closed from public.online_ordering_schedules;
