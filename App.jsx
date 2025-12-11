import React, { useState, useEffect, useMemo } from 'react';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithCustomToken, signInAnonymously, onAuthStateChanged } from 'firebase/auth';
import { getFirestore, collection, doc, setDoc, query, where, onSnapshot, updateDoc, Timestamp } from 'firebase/firestore';
import { ShoppingCart, LogOut, DollarSign, Clock, Users, XCircle } from 'lucide-react';

// --- CONFIGURACIÓN DE FIREBASE Y UTILIDADES ---

// NOTA CRÍTICA: Se usan valores de DEMO para que la aplicación cargue localmente.
// SI QUIERES GUARDAR DATOS REALES EN FIREBASE, DEBES REEMPLAZAR ESTOS VALORES.
const firebaseConfig = {
    apiKey: "AIzaSy...DEMO", 
    authDomain: "ssv-demo-proyecto.firebaseapp.com",
    projectId: "ssv-demo-proyecto",
};
const initialAuthToken = null;
const appId = 'ssv-local-demo';

// Inicialización de Firebase (con fallback para modo offline)
let app, auth, db;
if (typeof initializeApp === 'function' && Object.keys(firebaseConfig).length > 0) {
    try {
        app = initializeApp(firebaseConfig);
        db = getFirestore(app);
        auth = getAuth(app);
    } catch (e) {
        console.warn("Error al inicializar Firebase. Ejecutando en modo demo/offline.");
        auth = null;
        db = null;
    }
} else {
    auth = null;
    db = null;
}

// Colores de la Paleta "Bóveda Digital"
const COLORS = {
    NAVY: '#0F2C59',
    BLUE_ACTION: '#3E8EED',
    GREEN_SUCCESS: '#28A745',
    RED_ALERT: '#DC3545',
    GRAY_BG: '#F4F6F9',
};

// --- MOCK DATA ---

const MOCK_PRODUCTS = [
    { id: '1001', nombre: 'Pan de Molde Integral', precio_neto: 1890, stock: 50 },
    { id: '1002', nombre: 'Leche Descremada 1L', precio_neto: 990, stock: 100 },
    { id: '1003', nombre: 'Huevo (Unidad)', precio_neto: 250, stock: 200 },
    { id: '1004', nombre: 'Chocolate Barra 100g', precio_neto: 1250, stock: 40 },
    { id: '1005', nombre: 'Aguas Mineral 1.5L', precio_neto: 800, stock: 80 },
];

// --- FUNCIONES DE LÓGICA DE NEGOCIO ---

const IVA_RATE = 0.19;

/**
 * Calcula los totales para una línea de producto o para el carrito completo.
 * @param {number} precioNeto
 * @param {number} cantidad
 * @returns {{neto: number, iva: number, total: number}}
 */
const calcularLineaTotales = (precioNeto, cantidad) => {
    const neto = precioNeto * cantidad;
    const iva = Math.round(neto * IVA_RATE);
    const total = neto + iva;
    return { neto: Math.round(neto), iva, total };
};


// --- COMPONENTE PRINCIPAL DE LA APLICACIÓN ---

const App = () => {
    const [user, setUser] = useState(null);
    const [authReady, setAuthReady] = useState(false);
    const [route, setRoute] = useState('login');
    const [loading, setLoading] = useState(true);
    const [jornada, setJornada] = useState(null);

    // --- EFECTO DE AUTENTICACIÓN Y CONEXIÓN INICIAL ---
    useEffect(() => {
        // Modo OFFLINE/DEMO: Si Firebase (auth) falla o no tiene credenciales, carga como Jefe offline.
        if (!auth) {
            setAuthReady(true);
            setLoading(false);
            setUser({ uid: 'OFFLINE_USER', role: 'Jefe', email: 'demo@ssv.cl' });
            setRoute('jefatura');
            return;
        }

        const handleAuth = async () => {
            try {
                if (initialAuthToken) {
                    await signInWithCustomToken(auth, initialAuthToken);
                } else {
                    await signInAnonymously(auth);
                }
            } catch (error) {
                console.error("Error de autenticación, cayendo a anónimo:", error);
            } finally {
                setLoading(false);
            }
        };

        const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
            if (currentUser) {
                const isJefe = currentUser.uid.endsWith('1') || currentUser.uid.endsWith('2');
                const role = isJefe ? 'Jefe' : 'Vendedor';
                setUser({ uid: currentUser.uid, role, email: currentUser.email || 'usuario@ssv.cl' });
                setAuthReady(true);
                setRoute(role === 'Jefe' ? 'jefatura' : 'pos');
            } else {
                setUser(null);
                setAuthReady(true);
                setRoute('login');
            }
        });

        if (!user && !loading) handleAuth();

        return () => unsubscribe();
    }, [initialAuthToken, loading, user]);


    // --- EFECTO DE ESCUCHA DE JORNADA ---
    useEffect(() => {
        if (!authReady || !user || !db) return;

        const jornadaRef = collection(db, `artifacts/${appId}/users/${user.uid}/jornadas`);
        const q = query(jornadaRef, where('estado', '==', 'Abierta'));

        const unsubscribe = onSnapshot(q, (snapshot) => {
            if (!snapshot.empty) {
                const activeJornada = snapshot.docs[0].data();
                setJornada({ ...activeJornada, id: snapshot.docs[0].id });
                if (user.role === 'Vendedor') setRoute('pos');
            } else {
                setJornada(null);
            }
        }, (error) => {
            console.error("Error al escuchar jornada:", error);
        });

        return () => unsubscribe();
    }, [authReady, user]);

    // --- Componente de Ruta/Vista ---

    const renderContent = () => {
        if (loading || !authReady) {
            return <LoadingScreen />;
        }

        if (!user) {
            return <LoginScreen auth={auth} />;
        }

        switch (route) {
            case 'pos':
                return <POSScreen user={user} jornada={jornada} db={db} appId={appId} setRoute={setRoute} />;
            case 'jefatura':
                return <DashboardJefatura user={user} jornada={jornada} db={db} appId={appId} setRoute={setRoute} />;
            default:
                return <LoginScreen auth={auth} />;
        }
    };

    return (
        <div style={{ backgroundColor: COLORS.GRAY_BG }} className="min-h-screen font-sans">
            {renderContent()}
        </div>
    );
};

// --- PANTALLAS ESPECÍFICAS Y SUBCOMPONENTES ---

const LoadingScreen = () => (
    <div className="flex items-center justify-center min-h-screen bg-gray-100">
        <div className="text-xl font-semibold text-gray-700">Cargando Sistema SSV...</div>
    </div>
);

const LoginScreen = ({ auth }) => {
    const handleLogin = async () => {
        if (auth) {
            await signInAnonymously(auth);
        } else {
            // Modo offline/error: se recarga la app para iniciar como offline Jefe
            window.location.reload();
        }
    };

    return (
        <div className="flex items-center justify-center min-h-screen" style={{ backgroundColor: COLORS.GRAY_BG }}>
            <div className="p-8 bg-white rounded-xl shadow-2xl w-96">
                <h2 className="text-3xl font-bold mb-6 text-center" style={{ color: COLORS.NAVY }}>
                    Sistema Integrado de Ventas (SSV)
                </h2>
                <p className="text-center text-sm text-gray-500 mb-6">
                    Módulo de Autenticación. Seguridad Perimetral Activa.
                </p>
                <div className="space-y-4">
                    <button
                        onClick={handleLogin}
                        className="w-full py-3 rounded-lg text-white font-semibold transition duration-300 transform hover:scale-[1.02]"
                        style={{ backgroundColor: COLORS.BLUE_ACTION }}
                    >
                        Ingresar como Vendedor (Demo)
                    </button>
                    <button
                        onClick={handleLogin}
                        className="w-full py-3 rounded-lg text-white font-semibold transition duration-300 transform hover:scale-[1.02]"
                        style={{ backgroundColor: COLORS.NAVY }}
                    >
                        Ingresar como Jefe (Demo)
                    </button>
                </div>
                <p className="text-xs text-center text-gray-400 mt-6">
                    © 2025 Arquitectura Híbrida. V. 1.0.
                </p>
            </div>
        </div>
    );
};

const DashboardJefatura = ({ user, jornada, db, appId, setRoute }) => {
    const [cajaInicial, setCajaInicial] = useState(50000);
    const [message, setMessage] = useState('');
    const [ventas, setVentas] = useState([]);
    const [loadingVentas, setLoadingVentas] = useState(true);

    const isJornadaAbierta = !!jornada;
    const isOffline = !db;

    const ventasCollectionRef = useMemo(() => {
        if (!db) return null;
        return collection(db, `artifacts/${appId}/users/${user.uid}/ventas`);
    }, [db, appId, user.uid]);

    useEffect(() => {
        if (!db || !jornada || !ventasCollectionRef) {
            setLoadingVentas(false);
            return;
        }

        const q = query(ventasCollectionRef, where('jornadaId', '==', jornada.id));
        const unsubscribe = onSnapshot(q, (snapshot) => {
            const fetchedVentas = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
            setVentas(fetchedVentas);
            setLoadingVentas(false);
        }, (error) => {
            console.error("Error al obtener ventas:", error);
        });

        return () => unsubscribe();
    }, [db, jornada, ventasCollectionRef]);


    const totales = useMemo(() => {
        return ventas.reduce((acc, venta) => {
            acc.neto += venta.total_neto;
            acc.iva += venta.total_iva;
            acc.total += venta.total_final;
            return acc;
        }, { neto: 0, iva: 0, total: 0 });
    }, [ventas]);

    const handleAbrirJornada = async () => {
        if (isOffline) { setMessage('Modo DEMO: Conexión a DB no disponible.'); return; }
        if (!db || isJornadaAbierta) return;
        try {
            const jornadaRef = doc(collection(db, `artifacts/${appId}/users/${user.uid}/jornadas`));
            await setDoc(jornadaRef, {
                estado: 'Abierta',
                fecha_apertura: Timestamp.now(),
                caja_inicial: Number(cajaInicial),
                usuario_apertura_uid: user.uid,
            });
            setMessage('Jornada abierta con éxito. Ventas habilitadas.');
        } catch (error) {
            setMessage('Error al abrir jornada: ' + error.message);
            console.error("Error al abrir jornada:", error);
        }
    };

    const handleCerrarJornada = async () => {
        if (isOffline) { setMessage('Modo DEMO: Conexión a DB no disponible.'); return; }
        if (!db || !jornada) return;
        try {
            const jornadaDocRef = doc(db, `artifacts/${appId}/users/${user.uid}/jornadas`, jornada.id);
            await updateDoc(jornadaDocRef, {
                estado: 'Cerrada',
                fecha_cierre: Timestamp.now(),
                caja_final: jornada.caja_inicial + totales.total,
                total_ventas_dia: totales.total,
            });
            setMessage('Jornada cerrada con éxito. Ventas bloqueadas.');
            setVentas([]);
        } catch (error) {
            setMessage('Error al cerrar jornada: ' + error.message);
            console.error("Error al cerrar jornada:", error);
        }
    };

    const statusColor = isJornadaAbierta ? COLORS.GREEN_SUCCESS : COLORS.RED_ALERT;

    return (
        <div className="p-8 space-y-8 max-w-6xl mx-auto">
            <Header user={user} setRoute={setRoute} title="Panel de Jefatura y Control" isOffline={isOffline} />

            {/* Panel de Control de Jornada */}
            <div className="bg-white p-6 rounded-xl shadow-lg border-t-4" style={{ borderTopColor: COLORS.NAVY }}>
                <h3 className="text-2xl font-semibold mb-4" style={{ color: COLORS.NAVY }}>Control de Jornada</h3>
                <div className="flex items-center justify-between">
                    <p className="text-lg">Estado Actual:</p>
                    <span className="font-bold p-2 rounded-full text-white" style={{ backgroundColor: statusColor }}>
                        {isJornadaAbierta ? `Abierta (${jornada.id})` : 'Cerrada'}
                    </span>
                </div>

                <div className="mt-4 flex space-x-4">
                    {!isJornadaAbierta && (
                        <>
                            <input
                                type="number"
                                placeholder="Fondo Inicial ($)"
                                value={cajaInicial}
                                onChange={(e) => setCajaInicial(Number(e.target.value))}
                                className="p-2 border rounded w-1/3 focus:outline-none focus:ring-2"
                                style={{ borderColor: COLORS.NAVY }}
                            />
                            <button
                                onClick={handleAbrirJornada}
                                className="flex-1 py-2 rounded-lg text-white font-semibold transition duration-300 hover:opacity-80"
                                style={{ backgroundColor: COLORS.GREEN_SUCCESS }}
                                disabled={isOffline}
                            >
                                <Clock className="inline-block mr-2" size={18} /> Abrir Jornada
                            </button>
                        </>
                    )}

                    {isJornadaAbierta && (
                        <button
                            onClick={handleCerrarJornada}
                            className="flex-1 py-2 rounded-lg text-white font-semibold transition duration-300 hover:opacity-80"
                            style={{ backgroundColor: COLORS.RED_ALERT }}
                            disabled={isOffline}
                        >
                            <LogOut className="inline-block mr-2" size={18} /> Cerrar Jornada
                        </button>
                    )}
                </div>
                {message && <p className={`mt-3 p-2 rounded ${message.includes('ERROR') || isOffline ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>{message}</p>}
            </div>

            {/* Reporte Diario de Ventas */}
            {isJornadaAbierta && (
                <ReporteVentasDiarias jornada={jornada} totales={totales} ventas={ventas} loading={loadingVentas} />
            )}

            {/* Botón para la vista POS */}
            <div className="pt-4 border-t-2" style={{ borderColor: COLORS.NAVY }}>
                 <button
                    onClick={() => setRoute('pos')}
                    className="w-full py-4 rounded-lg text-white font-bold transition duration-300 transform hover:scale-[1.005]"
                    style={{ backgroundColor: COLORS.BLUE_ACTION }}
                >
                    <ShoppingCart className="inline-block mr-3" size={24} /> Ir a Terminal de Venta (POS)
                </button>
            </div>
        </div>
    );
};

const ReporteVentasDiarias = ({ jornada, totales, ventas, loading }) => (
    <div className="bg-white p-6 rounded-xl shadow-lg">
        <h3 className="text-2xl font-semibold mb-4" style={{ color: COLORS.NAVY }}>Reporte Diario - Jornada {jornada.id}</h3>
        <p className="text-sm text-gray-500 mb-4">Abierta desde: {jornada.fecha_apertura?.toDate().toLocaleString()}</p>
        
        {loading ? (
            <p>Cargando transacciones...</p>
        ) : (
            <>
                <div className="grid grid-cols-4 gap-4 mb-6">
                    <StatCard title="Fondo Inicial" value={jornada.caja_inicial} color={COLORS.NAVY} />
                    <StatCard title="Ventas Netas" value={totales.neto} color={COLORS.NAVY} />
                    <StatCard title="Total IVA (19%)" value={totales.iva} color={COLORS.NAVY} />
                    <StatCard title="Total Bruto (Caja)" value={totales.total + jornada.caja_inicial} color={COLORS.GREEN_SUCCESS} />
                </div>

                <h4 className="text-xl font-medium mb-3" style={{ color: COLORS.BLUE_ACTION }}>Detalle de Transacciones ({ventas.length})</h4>
                <div className="max-h-60 overflow-y-auto border rounded">
                    <table className="min-w-full text-sm">
                        <thead className="sticky top-0 bg-gray-100">
                            <tr>
                                <th className="p-2 text-left">ID Venta</th>
                                <th className="p-2 text-left">Fecha</th>
                                <th className="p-2 text-right">Neto</th>
                                <th className="p-2 text-right">IVA</th>
                                <th className="p-2 text-right">Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            {ventas.map((venta) => (
                                <tr key={venta.id} className="border-b hover:bg-gray-50">
                                    <td className="p-2">{venta.id.substring(0, 8)}</td>
                                    <td className="p-2">{venta.fecha_hora?.toDate().toLocaleTimeString()}</td>
                                    <td className="p-2 text-right">${venta.total_neto.toLocaleString('es-CL')}</td>
                                    <td className="p-2 text-right">${venta.total_iva.toLocaleString('es-CL')}</td>
                                    <td className="p-2 text-right font-semibold">${venta.total_final.toLocaleString('es-CL')}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
                {ventas.length === 0 && <p className="p-4 text-center text-gray-500">Aún no hay ventas registradas en esta jornada.</p>}
            </>
        )}
    </div>
);

const StatCard = ({ title, value, color }) => (
    <div className="p-4 bg-white border rounded-lg shadow-sm">
        <p className="text-sm font-medium text-gray-500">{title}</p>
        <p className="text-2xl font-bold mt-1" style={{ color: color }}>
            ${value.toLocaleString('es-CL')}
        </p>
    </div>
);

const POSScreen = ({ user, jornada, db, appId, setRoute }) => {
    const [cart, setCart] = useState([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [message, setMessage] = useState('');

    const isJornadaAbierta = !!jornada;
    const isOffline = !db;

    // Cálculo de Totales del Carrito
    const cartTotals = useMemo(() => {
        return cart.reduce((acc, item) => {
            const { neto, iva, total } = calcularLineaTotales(item.precio_neto, item.cantidad);
            acc.neto += neto;
            acc.iva += iva;
            acc.total += total;
            return acc;
        }, { neto: 0, iva: 0, total: 0 });
    }, [cart]);

    // Filtrado de Productos para Búsqueda
    const filteredProducts = useMemo(() => {
        if (!searchTerm) return MOCK_PRODUCTS;
        const lowerSearch = searchTerm.toLowerCase();
        return MOCK_PRODUCTS.filter(p =>
            p.nombre.toLowerCase().includes(lowerSearch) || p.id.includes(lowerSearch)
        );
    }, [searchTerm]);

    const handleAddProduct = (product) => {
        const existingItemIndex = cart.findIndex(item => item.id === product.id);

        if (existingItemIndex !== -1) {
            setCart(prevCart => prevCart.map((item, index) =>
                index === existingItemIndex ? { ...item, cantidad: item.cantidad + 1 } : item
            ));
        } else {
            setCart(prevCart => [...prevCart, { ...product, cantidad: 1 }]);
        }
        setSearchTerm('');
        setMessage(`Producto '${product.nombre}' agregado.`);
    };

    const handleRemoveItem = (index) => {
        setCart(prevCart => prevCart.filter((_, i) => i !== index));
    };

    const handleConfirmarVenta = async () => {
        if (isOffline) {
            setMessage('Modo DEMO: La conexión a DB está offline (simulando un fallo de túnel).');
            return;
        }
        if (!isJornadaAbierta) {
            setMessage('ERROR: La jornada no está abierta. Consulte a jefatura.');
            return;
        }
        if (cart.length === 0) {
            setMessage('ERROR: El carrito está vacío.');
            return;
        }

        try {
            const ventasRef = collection(db, `artifacts/${appId}/users/${user.uid}/ventas`);
            
            // Simulación de la estructura del informe
            const newSale = {
                fecha_hora: Timestamp.now(),
                vendedor_uid: user.uid,
                jornadaId: jornada.id,
                total_neto: cartTotals.neto,
                total_iva: cartTotals.iva,
                total_final: cartTotals.total,
                detalles: cart.map(item => ({
                    producto_id: item.id,
                    nombre: item.nombre,
                    cantidad: item.cantidad,
                    precio_neto_unitario: item.precio_neto,
                    total_neto_linea: calcularLineaTotales(item.precio_neto, item.cantidad).neto,
                })),
            };

            await setDoc(doc(ventasRef), newSale);

            setMessage(`Venta de $${cartTotals.total.toLocaleString('es-CL')} registrada con éxito!`);
            setCart([]); // Limpiar carrito después de la venta
        } catch (error) {
            setMessage('ERROR al guardar la venta: ' + error.message);
            console.error("Error al guardar venta:", error);
        }
    };

    if (!isJornadaAbierta && !isOffline) {
        return (
            <div className="flex items-center justify-center min-h-screen">
                <div className="p-8 bg-white rounded-xl shadow-2xl w-96 text-center">
                    <XCircle size={48} className="mx-auto mb-4" style={{ color: COLORS.RED_ALERT }} />
                    <h2 className="text-2xl font-bold mb-4" style={{ color: COLORS.NAVY }}>Jornada Cerrada</h2>
                    <p className="mb-6 text-gray-700">No puede registrar ventas. La jefatura debe abrir la jornada para habilitar el POS.</p>
                    <button
                        onClick={() => user.role === 'Jefe' ? setRoute('jefatura') : null}
                        className="py-2 px-4 rounded-lg text-white font-semibold"
                        style={{ backgroundColor: COLORS.BLUE_ACTION }}
                    >
                        {user.role === 'Jefe' ? 'Ir a Dashboard' : 'Esperar Apertura'}
                    </button>
                </div>
            </div>
        );
    }

    return (
        <div className="p-8 max-w-7xl mx-auto">
            <Header user={user} setRoute={setRoute} title="Terminal de Venta (POS)" isOffline={isOffline} />

            <div className="grid grid-cols-3 gap-8 mt-6">
                {/* Columna 1: Búsqueda y Productos */}
                <div className="col-span-2 space-y-4">
                    <h3 className="text-xl font-semibold mb-2" style={{ color: COLORS.NAVY }}>Búsqueda Rápida de Productos</h3>
                    <input
                        type="text"
                        placeholder="Buscar por código o nombre..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full p-3 border rounded-lg focus:outline-none focus:ring-2"
                        style={{ borderColor: COLORS.NAVY }}
                    />
                    
                    {/* Lista de Productos Filtrados */}
                    <div className="max-h-80 overflow-y-auto bg-white p-4 rounded-xl shadow-inner border">
                        {filteredProducts.map(product => (
                            <div key={product.id} className="flex justify-between items-center p-2 border-b last:border-b-0 hover:bg-gray-50">
                                <div>
                                    <p className="font-medium">{product.nombre} (Cod: {product.id})</p>
                                    <p className="text-sm text-gray-500">Neto: ${product.precio_neto.toLocaleString('es-CL')}</p>
                                </div>
                                <button
                                    onClick={() => handleAddProduct(product)}
                                    className="py-1 px-3 rounded-full text-white font-semibold text-sm transition duration-300 hover:opacity-90"
                                    style={{ backgroundColor: COLORS.GREEN_SUCCESS }}
                                >
                                    + Agregar
                                </button>
                            </div>
                        ))}
                    </div>

                    {/* Mensajes de Alerta/Éxito */}
                    {message && (
                        <p className={`p-3 rounded-lg text-sm font-medium ${message.startsWith('ERROR') || message.includes('offline') ? 'bg-red-100 text-red-700' : 'bg-blue-100 text-blue-700'}`}>
                            {message}
                        </p>
                    )}
                </div>

                {/* Columna 2: Carrito y Totales (La caja) */}
                <div className="col-span-1 space-y-4 bg-white p-6 rounded-xl shadow-2xl">
                    <h3 className="text-2xl font-bold mb-4" style={{ color: COLORS.NAVY }}>Resumen de Venta</h3>

                    {/* Detalle del Carrito */}
                    <div className="max-h-56 overflow-y-auto border rounded-lg p-2" style={{ borderColor: COLORS.GRAY_BG }}>
                        {cart.length === 0 ? (
                            <p className="text-center text-gray-500 p-4">Carrito vacío. Agregue productos.</p>
                        ) : (
                            cart.map((item, index) => (
                                <CartItem key={index} item={item} index={index} handleRemoveItem={handleRemoveItem} />
                            ))
                        )}
                    </div>

                    {/* Totales Financieros */}
                    <div className="p-4 border rounded-lg" style={{ borderColor: COLORS.NAVY }}>
                        <TotalRow label="Neto" value={cartTotals.neto} />
                        <TotalRow label="IVA (19%)" value={cartTotals.iva} />
                        <TotalRow label="Total a Pagar" value={cartTotals.total} isFinal={true} />
                    </div>

                    {/* Botón de Confirmación */}
                    <button
                        onClick={handleConfirmarVenta}
                        className="w-full py-4 rounded-lg text-white font-bold text-xl transition duration-300 transform hover:scale-[1.01]"
                        style={{ backgroundColor: COLORS.BLUE_ACTION }}
                        disabled={cart.length === 0}
                    >
                        <DollarSign className="inline-block mr-3" size={24} /> Confirmar Venta
                    </button>
                </div>
            </div>
        </div>
    );
};

// --- SUBCOMPONENTES ---

const Header = ({ user, setRoute, title, isOffline = false }) => (
    <header className="flex justify-between items-center p-4 bg-white rounded-xl shadow-lg">
        <h1 className="text-3xl font-extrabold" style={{ color: COLORS.NAVY }}>
            {title}
        </h1>
        <div className="flex items-center space-x-4">
            <p className={`text-sm font-bold ${isOffline ? 'text-red-600' : 'text-gray-700'}`}>
                {isOffline ? 'MODO OFFLINE/DEMO' : user.role}
            </p>
            {user.role === 'Jefe' && (
                <button
                    onClick={() => setRoute('jefatura')}
                    className="flex items-center py-2 px-3 rounded-lg text-white font-semibold text-sm transition duration-300 hover:opacity-80"
                    style={{ backgroundColor: COLORS.NAVY }}
                >
                    <Users size={16} className="mr-2" /> Gestión
                </button>
            )}
            {auth && (
                <button
                    onClick={() => auth.signOut()}
                    className="flex items-center py-2 px-3 rounded-lg text-white font-semibold text-sm transition duration-300 hover:opacity-80"
                    style={{ backgroundColor: COLORS.RED_ALERT }}
                >
                    <LogOut size={16} className="mr-2" /> Salir
                </button>
            )}
        </div>
    </header>
);

const CartItem = ({ item, index, handleRemoveItem }) => {
    const { total } = calcularLineaTotales(item.precio_neto, item.cantidad);
    return (
        <div className="flex justify-between items-center border-b p-2 last:border-b-0">
            <div className="flex-1">
                <p className="text-sm font-medium">{item.nombre}</p>
                <p className="text-xs text-gray-500">({item.cantidad} x ${item.precio_neto.toLocaleString('es-CL')} neto)</p>
            </div>
            <div className="w-1/4 text-right">
                <p className="font-semibold text-sm">${total.toLocaleString('es-CL')}</p>
            </div>
            <button
                onClick={() => handleRemoveItem(index)}
                className="ml-4 text-gray-400 hover:text-red-500 transition duration-300"
            >
                <XCircle size={16} />
            </button>
        </div>
    );
};

const TotalRow = ({ label, value, isFinal = false }) => (
    <div className={`flex justify-between ${isFinal ? 'mt-3 pt-3 border-t-2' : ''}`} style={{ borderColor: isFinal ? COLORS.NAVY : 'none' }}>
        <p className={`font-medium ${isFinal ? 'text-xl' : 'text-md'}`} style={{ color: isFinal ? COLORS.BLUE_ACTION : COLORS.NAVY }}>
            {label}
        </p>
        <p className={`font-bold ${isFinal ? 'text-2xl' : 'text-md'}`} style={{ color: isFinal ? COLORS.GREEN_SUCCESS : COLORS.NAVY }}>
            ${value.toLocaleString('es-CL')}
        </p>
    </div>
);

export default App;