import { createRouter, createWebHashHistory } from 'vue-router';
import Login from './views/Login.vue';
import Home from './views/Home.vue';
import Rooms from './views/Rooms.vue';
import RoomDetail from './views/RoomDetail.vue';
import Bills from './views/Bills.vue';
import BillDetail from './views/BillDetail.vue';
import BillNew from './views/BillNew.vue';
import Generate from './views/Generate.vue';
import Meter from './views/Meter.vue';
import MeterSheet from './views/MeterSheet.vue';
import Record from './views/Record.vue';
import Mine from './views/Mine.vue';
import AdminUsers from './views/AdminUsers.vue';
import { getToken, getUser } from './api.js';

const routes = [
  { path: '/login', name: 'login', component: Login, meta: { title: '登录' } },
  { path: '/', name: 'home', component: Home, meta: { title: '工作台', tab: true } },
  { path: '/rooms', name: 'rooms', component: Rooms, meta: { title: '房源', tab: true } },
  { path: '/rooms/:id', name: 'room-detail', component: RoomDetail, meta: { title: '房间详情' } },
  { path: '/bills', name: 'bills', component: Bills, meta: { title: '账单', tab: true } },
  { path: '/bills/new', name: 'bill-new', component: BillNew, meta: { title: '生成账单' } },
  { path: '/bills/generate', name: 'generate', component: Generate, meta: { title: '批量生成账单' } },
  { path: '/bills/:id', name: 'bill-detail', component: BillDetail, meta: { title: '账单详情' } },
  { path: '/meter', name: 'meter', component: Meter, meta: { title: '抄表' } },
  { path: '/meter-sheet', name: 'meter-sheet', component: MeterSheet, meta: { title: '抄表公示导出' } },
  { path: '/record', name: 'record', component: Record, meta: { title: '记账流水' } },
  { path: '/mine', name: 'mine', component: Mine, meta: { title: '我的', tab: true } },
  { path: '/admin/users', name: 'admin-users', component: AdminUsers, meta: { title: '账号管理', admin: true } },
  { path: '/:pathMatch(.*)*', redirect: '/' },
];

const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior() { return { top: 0 }; },
});

router.beforeEach((to) => {
  const token = getToken();
  if (to.path !== '/login' && !token) return { path: '/login' };
  if (to.path === '/login' && token) return { path: '/' };
  if (to.meta.admin) {
    const u = getUser();
    const rr = u && (u.realRole || u.role);
    if (rr !== 'admin' && rr !== 'superadmin') return { path: '/' };
  }
  return true;
});

router.afterEach((to) => {
  document.title = `${to.meta.title || ''} · RentBill 公寓账单`;
});

export default router;