import { createRouter, createWebHashHistory } from "vue-router";

const WelcomeView = () => import("@/features/welcome/WelcomeView.vue");
const AppWorkbenchView = () => import("@/features/workbench/AppWorkbenchView.vue");

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: "/",
      redirect: "/welcome"
    },
    {
      path: "/welcome",
      component: WelcomeView
    },
    {
      path: "/app",
      component: AppWorkbenchView
    },
    {
      path: "/:pathMatch(.*)*",
      redirect: "/welcome"
    }
  ]
});

export default router;
