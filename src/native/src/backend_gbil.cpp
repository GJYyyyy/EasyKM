#include "backend.h"
#include "gbil.h"

// 硬件后端：直接转发到 gbil SDK 的导出函数。
class GbilBackend final : public Backend {
public:
    const char* name() const override { return "gbil"; }

    int presskeybyname(const std::string& key) override          { return ::presskeybyname(key.c_str()); }
    int presskeybyvalue(int key) override                        { return ::presskeybyvalue(key); }
    int releasekeybyname(const std::string& key) override        { return ::releasekeybyname(key.c_str()); }
    int releasekeybyvalue(int key) override                      { return ::releasekeybyvalue(key); }
    int pressandreleasekeybyname(const std::string& key) override{ return ::pressandreleasekeybyname(key.c_str()); }
    int pressandreleasekeybyvalue(int key) override              { return ::pressandreleasekeybyvalue(key); }
    int iskeypressedbyname(const std::string& key) override      { return ::iskeypressedbyname(key.c_str()); }
    int iskeypressedbyvalue(int key) override                    { return ::iskeypressedbyvalue(key); }
    int releaseallkey() override                                 { return ::releaseallkey(); }
    int inputstring(const std::string& str) override             { return ::inputstring(str.c_str()); }
    int getcapslock() override                                   { return ::getcapslock(); }
    int getnumlock() override                                    { return ::getnumlock(); }

    int setcasesensitive(int cs) override                        { return ::setcasesensitive(cs); }
    int setpresskeydelay(int mind, int maxd) override            { return ::setpresskeydelay(mind, maxd); }
    int setinputstringintervaltime(int mind, int maxd) override  { return ::setinputstringintervaltime(mind, maxd); }

    int pressmousebutton(int mbtn) override                      { return ::pressmousebutton(mbtn); }
    int releasemousebutton(int mbtn) override                    { return ::releasemousebutton(mbtn); }
    int pressandreleasemousebutton(int mbtn) override            { return ::pressandreleasemousebutton(mbtn); }
    int ismousebuttonpressed(int mbtn) override                  { return ::ismousebuttonpressed(mbtn); }
    int releaseallmousebutton() override                         { return ::releaseallmousebutton(); }
    int movemouserelative(int x, int y) override                 { return ::movemouserelative(x, y); }
    int movemouseto(int x, int y) override                       { return ::movemouseto(x, y); }
    int getmousex() override                                     { return ::getmousex(); }
    int getmousey() override                                     { return ::getmousey(); }
    int setmouseposition(int x, int y) override                  { return ::setmouseposition(x, y); }
    int movemousewheel(int z) override                           { return ::movemousewheel(z); }

    int setpressmousebuttondelay(int mind, int maxd) override    { return ::setpressmousebuttondelay(mind, maxd); }
    int setmousemovementdelay(int mind, int maxd) override       { return ::setmousemovementdelay(mind, maxd); }
    int setmousemovementspeed(int speedvalue) override           { return ::setmousemovementspeed(speedvalue); }
};

Backend* createGbilBackend() { return new GbilBackend(); }
