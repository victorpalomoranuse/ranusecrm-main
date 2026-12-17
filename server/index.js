import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import authRoutes from './routes/auth.routes.js';
import productsRoutes from './routes/products.routes.js';
import projectsRoutes from './routes/projects.routes.js';
import usersRoutes from './routes/users.routes.js';
import portfolioRoutes from './routes/portfolio.routes.js';
import clientProjectsRoutes from './routes/client-projects.routes.js';
import historiaRoutes from './routes/historia.routes.js';
import hojasRoutes from './routes/hojas.routes.js';
import miDashboardRoutes from './routes/mi-dashboard.routes.js';
import oficinasRoutes from './routes/oficinas.routes.js';
import asistenteDisenoRoutes from './routes/asistente-diseno.routes.js';
import agenteProyectoRoutes from './routes/agente-proyecto.routes.js';
import renderPromptsRoutes from './routes/render-prompts.routes.js';
import combinadorRoutes from './routes/combinador.routes.js';
import mobiliarioRoutes from './routes/mobiliario.routes.js';
import manualesRoutes from './routes/manuales.routes.js';
import laminaZonasRoutes from './routes/lamina-zonas.routes.js';
import importarPlanosRoutes from './routes/importar-planos.routes.js';
import iaConversacionesRoutes from './routes/ia-conversaciones.routes.js';
import conocimientoRoutes from './routes/conocimiento.routes.js';
import medicionRoutes from './routes/medicion.routes.js';
import renderIaRoutes from './routes/render-ia.routes.js';
import estudioIdeasRoutes from './routes/estudio-ideas.routes.js';
import iaChatsRoutes from './routes/ia-chats.routes.js';
import redesRoutes from './routes/redes.routes.js';
import visorAyudaRoutes from './routes/visor-ayuda.routes.js';
import renderNubeRoutes from './routes/render-nube.routes.js';
import biblioteca3dRoutes from './routes/biblioteca3d.routes.js';
import medicionSketchupRoutes from './routes/medicion-sketchup.routes.js';
import tourPublicoRoutes from './routes/tour-publico.routes.js';
import historiaPublicaRoutes from './routes/historia-publica.routes.js';
import homegymRoutes from './routes/homegym.routes.js';
import employeesRoutes from './routes/employees.routes.js';
import catalogRoutes from './routes/catalog.routes.js';
import referencesRoutes from './routes/references.routes.js';
import contactsRoutes from './routes/contacts.routes.js';
import budgetsRoutes from './routes/budgets.routes.js';
import tasksRoutes from './routes/tasks.routes.js';
import phaseTaskTemplatesRoutes from './routes/phase-task-templates.routes.js';
import eventsRoutes from './routes/events.routes.js';
import settingsRoutes from './routes/settings.routes.js';
import leadsRoutes from './routes/leads.routes.js';
import resourcesRoutes from './routes/resources.routes.js';
import rolesRoutes from './routes/roles.routes.js';
import ventasRoutes from './routes/ventas.routes.js';
import finanzasRoutes from './routes/finanzas.routes.js';
import objetivosRoutes from './routes/objetivos.routes.js';
import comisionesRoutes from './routes/comisiones.routes.js';
import categoriesRoutes from './routes/categories.routes.js';
import needsFormRoutes from './routes/needs-form.routes.js';
import obraRoutes from './routes/obra.routes.js';
import cobrosRoutes from './routes/cobros.routes.js';
import aiBudgetRoutes from './routes/ai-budget.routes.js';
import aiSetterRoutes from './routes/ai-setter.routes.js';
import aiFinanzasRoutes from './routes/ai-finanzas.routes.js';
import settingRoutes from './routes/setting.routes.js';
import llamadasRoutes from './routes/llamadas.routes.js';
import { sincronizarFathom } from './utils/fathom-sync.js';
import { sincronizarDealMaker } from './utils/dealmaker-sync.js';
import { sincronizarAgendas } from './utils/dealmaker-agendas.js';
import { supabase } from './config/supabase.js';
import memoriaRoutes from './routes/memoria.routes.js';
import calendarFeedRoutes from './routes/calendar-feed.routes.js';
import agendaRoutes from './routes/agenda.routes.js';
import whatsappRoutes from './routes/whatsapp.routes.js';
import whatsappAsistenteRoutes from './routes/whatsapp-asistente.routes.js';
import telegramAsistenteRoutes from './routes/telegram-asistente.routes.js';
import asistenteCrmRoutes from './routes/asistente-crm.routes.js';
import asistenteEmpresaRoutes from './routes/asistente-empresa.routes.js';
import estudioVideoRoutes from './routes/estudio-video.routes.js';
import { enviarResumenDiario } from './utils/resumen-diario.js';
import callSlotsRoutes, { enviarRecordatoriosLlamadas, generarSlotsDesdeReglas } from './routes/call-slots.routes.js';
dotenv.config();

// Un error suelto en un trabajo de segundo plano (por ejemplo un modelo 3D con IA) no debe tumbar el servidor: tumbarlo borra los trabajos en marcha
process.on('unhandledRejection', (e) => { console.error('unhandledRejection:', e && e.stack ? e.stack : e); });
process.on('uncaughtException', (e) => { console.error('uncaughtException:', e && e.stack ? e.stack : e); });
const app = express();
const PORT = process.env.PORT || 3001;
app.set('trust proxy', 1);

const allowedOrigins = [
  'http://localhost:5173',
  'https://www.ranusedesign.com',
  'https://ranusedesign.com',
  process.env.FRONTEND_URL,
].filter(Boolean);

const corsMw = cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) callback(null, true);
    else callback(new Error('Not allowed by CORS'));
  },
  credentials: true
});
// Los webhooks de WhatsApp los llama Meta (servidor a servidor): no pasan por CORS; ya se protegen con su firma HMAC y su token.
app.use((req, res, next) => (req.path.startsWith('/api/whatsapp') ? next() : corsMw(req, res, next)));

// verify: guarda el cuerpo crudo de cada petición en req.rawBody — lo
// necesita el webhook de WhatsApp (server/routes/whatsapp.routes.js) para
// comprobar la firma HMAC que manda Meta, que se calcula sobre los bytes
// exactos recibidos (JSON.stringify del body ya parseado podría no coincidir
// byte a byte). Para el resto de rutas no cambia nada.
app.use(express.json({ limit: '25mb', verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));

app.use((req, res, next) => {
  console.log(new Date().toISOString() + ' - ' + req.method + ' ' + req.path);
  next();
});

app.get('/', (req, res) => {
  res.json({ message: 'Ranuse Design API', status: 'running', version: '1.0.0' });
});

app.use('/api/auth', authRoutes);
app.use('/api/products', productsRoutes);
app.use('/api/projects', projectsRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/portfolio', portfolioRoutes);
app.use('/api/client-projects', clientProjectsRoutes);
app.use('/api/historia', historiaRoutes);
app.use('/api/hojas', hojasRoutes);
app.use('/api/mi-dashboard', miDashboardRoutes);
app.use('/api/oficinas', oficinasRoutes);
app.use('/api/asistente-diseno', asistenteDisenoRoutes);
app.use('/api/agente-proyecto', agenteProyectoRoutes);
app.use('/api/agente-proyecto', renderPromptsRoutes);
app.use('/api/combinador', combinadorRoutes);
app.use('/api/mobiliario', mobiliarioRoutes);
app.use('/api/manuales', manualesRoutes);
app.use('/api/lamina-zonas', laminaZonasRoutes);
app.use('/api/importar-planos', importarPlanosRoutes);
app.use('/api/ia-conversaciones', iaConversacionesRoutes);
app.use('/api/conocimiento', conocimientoRoutes);
app.use('/api/medicion-publico', medicionSketchupRoutes); // enlace de solo lectura para SketchUp (firmado)
app.use('/api/tour-publico', tourPublicoRoutes); // tour 360° para el cliente (solo lectura, firmado)
app.use('/api/medicion', medicionRoutes);
app.use('/api/render-ia', renderIaRoutes);
app.use('/api/estudio-ideas', estudioIdeasRoutes);
app.use('/api/ia-chats', iaChatsRoutes);
app.use('/api/redes', redesRoutes);
app.use('/api/visor-ayuda', visorAyudaRoutes);
app.use('/api/render-nube', renderNubeRoutes);
app.use('/api/biblioteca3d', biblioteca3dRoutes);
app.use('/api/historia-publica', historiaPublicaRoutes);
app.use('/api/homegym', homegymRoutes); // Home Gym Studio: catálogo y solicitud pública + revisión del equipo
app.use('/api/employees', employeesRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/references', referencesRoutes);
app.use('/api/contacts', contactsRoutes);
app.use('/api/budgets', budgetsRoutes);
app.use('/api/tasks', tasksRoutes);
app.use('/api/phase-task-templates', phaseTaskTemplatesRoutes);
app.use('/api/events', eventsRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/leads', leadsRoutes);
app.use('/api/resources', resourcesRoutes);
app.use('/api/roles', rolesRoutes);
app.use('/api/ventas', ventasRoutes);
app.use('/api/finanzas', finanzasRoutes);
app.use('/api/objetivos', objetivosRoutes);
app.use('/api/comisiones', comisionesRoutes);
app.use('/api/categories', categoriesRoutes);
app.use('/api/needs-form', needsFormRoutes);
app.use('/api/obra', obraRoutes);
app.use('/api/cobros', cobrosRoutes);
app.use('/api/ai-budget', aiBudgetRoutes);
app.use('/api/ai-setter', aiSetterRoutes);
app.use('/api/ai-finanzas', aiFinanzasRoutes);
app.use('/api/setting', settingRoutes);
app.use('/api/llamadas', llamadasRoutes);
app.use('/api/whatsapp', whatsappRoutes);
app.use('/api/whatsapp-asistente', whatsappAsistenteRoutes);
app.use('/api/telegram-asistente', telegramAsistenteRoutes);
app.use('/api/asistente-personal', asistenteCrmRoutes);
app.use('/api/asistente-empresa', asistenteEmpresaRoutes); // asistente con el contexto de la empresa para todo el equipo (sin datos de personas)
app.use('/api/estudio-video', estudioVideoRoutes);
app.use('/api/memoria', memoriaRoutes);
app.use('/api/calendar', calendarFeedRoutes);
app.use('/api/agenda', agendaRoutes);
app.use('/api/call-slots', callSlotsRoutes);
app.use((req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada', path: req.path });
});

app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(err.status || 500).json({
    error: err.message || 'Error interno del servidor'
  });
});

app.listen(PORT, () => {
  console.log('Ranuse Design API Server - Puerto: ' + PORT);
});

// Recordatorios de llamadas agendadas: revisa cada 15 minutos si hay alguna
// dentro de las próximas 24h a la que aún no se le haya mandado el email.
// Resumen diario por email (tareas y eventos del día) a partir de las 8:00 Madrid.
setInterval(enviarResumenDiario, 10 * 60 * 1000);
setTimeout(enviarResumenDiario, 20 * 1000);

setInterval(enviarRecordatoriosLlamadas, 15 * 60 * 1000);
enviarRecordatoriosLlamadas(); // primera pasada al arrancar, no hace falta esperar 15 min

// Genera los huecos reales de las próximas semanas a partir de las reglas
// de disponibilidad recurrente — una vez al día basta (los huecos ya
// generados no se tocan), más una pasada al arrancar.
setInterval(generarSlotsDesdeReglas, 24 * 60 * 60 * 1000);
import('./routes/redes.routes.js').then(m => { const tick = () => m.sincronizarHistoriasIG().catch(() => {}); setTimeout(tick, 60 * 1000); setInterval(tick, 3 * 60 * 60 * 1000); const tickPubs = () => m.sincronizarAuto?.().catch(() => {}); setTimeout(tickPubs, 3 * 60 * 1000); setInterval(tickPubs, 6 * 60 * 60 * 1000); }).catch(() => {});
generarSlotsDesdeReglas();

// Llamadas de Fathom de todo el equipo → tabla llamadas, pegadas a su lead (cada 30 min).
const tickFathom = () => sincronizarFathom().then(r => { if (r?.nuevas) console.log('Fathom:', r); }).catch(e => console.error('Fathom:', e.message));
setTimeout(tickFathom, 90 * 1000);
setInterval(tickFathom, 30 * 60 * 1000);

// DealMakerIA (setter con IA de Hernán) → leads, estados y mensajes del CRM, cada 5 min (casi en tiempo real).
// El resultado de cada pasada (o el error) queda en sync_estado → dealmaker_ultimo, para poder revisarlo sin ver los logs.
const apuntarDealMaker = (valor) => supabase.from('sync_estado').upsert({ clave: 'dealmaker_ultimo', valor: JSON.stringify(valor), updated_at: new Date().toISOString() }).then(() => {}, () => {});
const tickDealMaker = () => sincronizarDealMaker().then(r => { apuntarDealMaker(r); if (r?.eventos) console.log('DealMakerIA:', r); }).catch(e => { apuntarDealMaker({ error: e.message }); console.error('DealMakerIA:', e.message); });
setTimeout(tickDealMaker, 2 * 60 * 1000);
setInterval(tickDealMaker, 5 * 60 * 1000);

// Citas de DealMakerIA (agendadas, hechas, no-show, cerradas) para el embudo de Métricas, cada 5 min.
const tickAgendas = () => sincronizarAgendas().then(r => { if (r?.eventos) console.log('DealMakerIA agendas:', r); }).catch(e => console.error('DealMakerIA agendas:', e.message));
setTimeout(tickAgendas, 3 * 60 * 1000);
setInterval(tickAgendas, 5 * 60 * 1000);

export default app;
