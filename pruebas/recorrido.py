# Recorrido completo sobre el sitio construido y la base simulada.
#
#   node pruebas/base-simulada.mjs                 (una terminal)
#   node pruebas/construir.mjs --servir            (otra)
#   python pruebas/recorrido.py http://127.0.0.1:4173
#
#   --base=URL      base simulada (por defecto http://127.0.0.1:54329)
#   --sin-cliente   no usa la página del cliente: el pedido se crea directamente en la base
#   --capturas=DIR  carpeta de capturas
import base64, json, pathlib, sys, time, urllib.request
from playwright.sync_api import sync_playwright

args = [a for a in sys.argv[1:] if not a.startswith('--')]
opc = dict(a[2:].partition('=')[::2] for a in sys.argv[1:] if a.startswith('--'))
if not args:
    sys.exit('Uso: python pruebas/recorrido.py http://127.0.0.1:4173 [--sin-cliente] [--base=URL] [--capturas=DIR]')
SITIO = args[0].rstrip('/')
BASE = opc.get('base', 'http://127.0.0.1:54329').rstrip('/')
CAPTURAS = pathlib.Path(opc.get('capturas') or 'D:/CLAUDE-temp/ouioui-pruebas/capturas')
CAPTURAS.mkdir(parents=True, exist_ok=True)
CODIGOS = {'caja': '400004', 'cocina': '300003'}  # inventados, ver datos-ficticios.mjs
CLIENTE = 'Camila Prueba'
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==')


def llamar(ruta, cuerpo=None, metodo=None):
    datos = None if cuerpo is None else json.dumps(cuerpo).encode()
    pide = urllib.request.Request(BASE + ruta, data=datos, method=metodo or ('POST' if datos else 'GET'),
                                  headers={'Content-Type': 'application/json', 'Prefer': 'return=representation'})
    with urllib.request.urlopen(pide, timeout=10) as r:
        texto = r.read()
    return json.loads(texto) if texto else None


ABIERTAS = []  # páginas abiertas


def esperar(que, prueba, segundos=25):
    limite = time.time() + segundos
    while time.time() < limite:
        valor = prueba()
        if valor:
            return valor
        # Con Playwright síncrono, time.sleep dejaría paradas las peticiones interceptadas.
        if ABIERTAS:
            ABIERTAS[-1].wait_for_timeout(400)
        else:
            time.sleep(0.4)
    raise AssertionError(f'no ocurrió: {que}')


def pedido_cliente():
    return next((o for o in llamar('/__estado')['orders'] if o['client_nom'] == CLIENTE), None)


def paso(texto):
    print('OK', texto, flush=True)


def solo_local(contexto):
    """Nada sale a internet: las imágenes de Cloudinary se sustituyen y lo demás se corta."""
    def filtro(ruta):
        url = ruta.request.url
        if url.startswith(('http://127.0.0.1', 'http://localhost', 'data:', 'blob:')):
            ruta.continue_()
        elif 'res.cloudinary.com' in url:
            ruta.fulfill(status=200, content_type='image/png', body=PNG)
        else:
            ruta.abort()
    contexto.route('**/*', filtro)


def pulsar(pagina, selector, segundos=8):
    elemento = pagina.locator(selector).locator('visible=true').first
    elemento.scroll_into_view_if_needed(timeout=segundos * 1000)
    elemento.click(timeout=segundos * 1000)


def cliente_pide(pagina):
    pagina.goto(SITIO + '/', wait_until='load')
    pagina.wait_for_timeout(2000)  # precios y disponibilidad llegan de la base
    preferidos = ['[data-add="coca"]', '[data-add="aros"]', '[data-add]']
    plato = next((s for s in preferidos if pagina.locator(s).locator('visible=true').count()), preferidos[-1])
    pulsar(pagina, plato)
    pulsar(pagina, '[data-panel=""], [data-panel="pedido"]')
    pulsar(pagina, '.o-panel [data-panel="datos"]')
    for campo, valor in dict(dir='Calle de prueba 1', bar='Barrio de prueba', nom=CLIENTE, cel='3000000000').items():
        caja = pagina.locator(f'[data-d="{campo}"]')
        if caja.count():
            caja.first.fill(valor)
    if pagina.locator('[data-pago="tra"]').count():
        pulsar(pagina, '[data-pago="tra"]')
    pagina.locator('input[type="file"]').first.set_input_files(
        files=[{'name': 'comprobante.png', 'mimeType': 'image/png', 'buffer': PNG}])
    pagina.wait_for_timeout(800)
    pulsar(pagina, '[data-envia]')


def cliente_por_base():
    """Sustituye la página del cliente: inserta lo que ella enviaría."""
    producto = llamar('/rest/v1/products?select=id,nom_produit,prix_vente')[-1]
    pedido = llamar('/rest/v1/orders', {
        'type': 'pedir_en_linea', 'statut': 'pendiente_validacion', 'estado_cocina': 'no_enviado', 'payment_status': 'unpaid',
        'payment_method': 'transferencia', 'client_nom': CLIENTE, 'client_telephone': '3000000000',
        'client_adresse': 'Calle de prueba 1', 'receipt_url': 'https://res.cloudinary.com/pruebas-ficticio/r.png',
        'subtotal': producto['prix_vente'] + 8000, 'total_discount': 0})[0]
    llamar('/rest/v1/order_items', {
        'order_id': pedido['id'], 'produit_id': producto['id'], 'nom_produit': producto['nom_produit'],
        'prix_unitaire': producto['prix_vente'], 'quantite': 1, 'excluded_ingredients': [], 'commentaire': None,
        'estado': 'en_attente', 'selected_extras': []})


def entrar(pagina, rol):
    pagina.goto(SITIO + '/login', wait_until='load')
    pagina.get_by_role('button', name='1', exact=True).wait_for(timeout=15000)
    for cifra in CODIGOS[rol]:
        pagina.get_by_role('button', name=cifra, exact=True).click()
    pagina.wait_for_url(lambda u: not u.endswith('/login'), timeout=15000)


errores = []
llamar('/__reset', metodo='POST')
with sync_playwright() as p:
    navegador = p.chromium.launch(channel='chrome')
    paginas = {}

    def nueva(nombre, **opciones):
        contexto = navegador.new_context(**opciones)
        solo_local(contexto)
        pagina = contexto.new_page()
        pagina.on('pageerror', lambda e, n=nombre: errores.append(f'{n}: {str(e)[:200]}'))
        paginas[nombre] = pagina
        ABIERTAS.append(pagina)
        return pagina

    try:
        sin_cliente = 'sin-cliente' in opc
        if sin_cliente:
            cliente_por_base()
        else:
            cliente = nueva('cliente', viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
            cliente_pide(cliente)
        pedido = esperar('el pedido llega a la base', pedido_cliente)
        assert pedido['statut'] == 'pendiente_validacion' and pedido['estado_cocina'] == 'no_enviado', pedido
        assert pedido['receipt_url'], 'el pedido llega sin comprobante'
        lineas = esperar('las líneas llegan a la base',
                         lambda: [i for i in llamar('/__estado')['order_items'] if i['order_id'] == pedido['id']])
        assert all(i['produit_id'] for i in lineas if i['nom_produit'] != 'Domicilio'), lineas
        paso(f"pedido en la base: {len(lineas)} línea(s), total {pedido['total']}")

        seguimiento = None
        if not sin_cliente:
            cliente.wait_for_timeout(1500)
            if cliente.locator('[data-sigue]').count():
                pulsar(cliente, '[data-sigue]')
            cliente.wait_for_timeout(1500)
            seguimiento = lambda: cliente.locator('[role="status"]').locator('visible=true').first.inner_text()
            antes = seguimiento()
            paso(f'el cliente ve: {antes}')

        caja = nueva('caja', viewport={'width': 1366, 'height': 768})
        entrar(caja, 'caja')
        caja.goto(SITIO + '/para-llevar', wait_until='load')
        caja.get_by_text(CLIENTE).first.wait_for(timeout=15000)
        caja.get_by_role('button', name='Validar').first.click()
        esperar('el pedido pasa a cocina', lambda: pedido_cliente()['estado_cocina'] == 'recibido')
        paso('el equipo acepta el pedido en /para-llevar')

        cocina = nueva('cocina', viewport={'width': 1366, 'height': 768})
        entrar(cocina, 'cocina')
        cocina.goto(SITIO + '/cocina', wait_until='load')
        listo = cocina.get_by_role('button', name='Listo').first
        listo.wait_for(timeout=15000)
        cocina.screenshot(path=str(CAPTURAS / 'cocina.png'))
        if seguimiento:
            en_cocina = esperar('el seguimiento avanza a cocina', lambda: seguimiento() != antes and seguimiento())
            paso(f'el cliente ve: {en_cocina}')
        listo.click()
        esperar('el ticket queda listo', lambda: pedido_cliente()['estado_cocina'] == 'listo')
        paso('la cocina ve el pedido en /cocina y lo termina')
        if seguimiento:
            final = esperar('el seguimiento avanza a listo', lambda: seguimiento() != en_cocina and seguimiento())
            paso(f'el cliente ve: {final}')

        fallos_base = llamar('/__estado')['_errores']
        assert not fallos_base, f'la base rechazó peticiones: {fallos_base[:3]}'
        assert not errores, f'errores de JavaScript: {errores}'
        print('RECORRIDO OK' + (' (sin la página del cliente)' if sin_cliente else ''))
        codigo = 0
    except Exception as e:
        print('RECORRIDO ROTO:', str(e)[:600])
        for nombre, pagina in paginas.items():
            pagina.screenshot(path=str(CAPTURAS / f'roto-{nombre}.png'))
        print('errores de JavaScript:', errores)
        print('peticiones rechazadas por la base:', llamar('/__estado')['_errores'][:5])
        print('capturas en', CAPTURAS)
        codigo = 1
    navegador.close()
sys.exit(codigo)
