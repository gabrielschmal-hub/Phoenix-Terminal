# In the first week of a month Phoenix greets you with "December is closed". That page would lie over whatever a test is about to tap, so the tests that
# use today's date import this: it says the greeting has been seen.
from playwright.async_api import Browser, BrowserType
JS = """(() => { const was = Storage.prototype.getItem; Storage.prototype.getItem = function(k){ if (String(k).startsWith('phoenix.wealth.closed.')){ const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth() - 1, 1)).toISOString().slice(0, 7); } return was.call(this, k); }; })()"""
def _wrap(cls, name):
    real = getattr(cls, name)
    async def f(self, *a, **k): c = await real(self, *a, **k); await c.add_init_script(JS); return c
    setattr(cls, name, f)
_wrap(Browser, "new_context"); _wrap(BrowserType, "launch_persistent_context")
