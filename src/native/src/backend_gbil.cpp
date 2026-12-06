#include "backend.h"
#include "gbil_api.h"

// 硬件后端：转发到动态加载的 gbil 函数指针表（见 gbil_api.h）。
// 不再直接 include gbil.h，避免对 gbild64.lib 的静态链接。
class GbilBackend final : public Backend {
public:
    const char* name() const override { return "gbil"; }

    int presskeybyname(const std::string& key) override          { return gbilApi().presskeybyname(key.c_str()); }
    int presskeybyvalue(int key) override                        { return gbilApi().presskeybyvalue(key); }
    int releasekeybyname(const std::string& key) override        { return gbilApi().releasekeybyname(key.c_str()); }
    int releasekeybyvalue(int key) override                      { return gbilApi().releasekeybyvalue(key); }
    int pressandreleasekeybyname(const std::string& key) override{ return gbilApi().pressandreleasekeybyname(key.c_str()); }
    int pressandreleasekeybyvalue(int key) override              { return gbilApi().pressandreleasekeybyvalue(key); }
    int iskeypressedbyname(const std::string& key) override      { return gbilApi().iskeypressedbyname(key.c_str()); }
    int iskeypressedbyvalue(int key) override                    { return gbilApi().iskeypressedbyvalue(key); }
    int releaseallkey() override                                 { return gbilApi().releaseallkey(); }
    int inputstring(const std::string& str) override             { return gbilApi().inputstring(str.c_str()); }
    int getcapslock() override                                   { return gbilApi().getcapslock(); }
    int getnumlock() override                                    { return gbilApi().getnumlock(); }

    int setcasesensitive(int cs) override                        { return gbilApi().setcasesensitive(cs); }
    int setpresskeydelay(int mind, int maxd) override            { return gbilApi().setpresskeydelay(mind, maxd); }
    int setinputstringintervaltime(int mind, int maxd) override  { return gbilApi().setinputstringintervaltime(mind, maxd); }

    int pressmousebutton(int mbtn) override                      { return gbilApi().pressmousebutton(mbtn); }
    int releasemousebutton(int mbtn) override                    { return gbilApi().releasemousebutton(mbtn); }
    int pressandreleasemousebutton(int mbtn) override            { return gbilApi().pressandreleasemousebutton(mbtn); }
    int ismousebuttonpressed(int mbtn) override                  { return gbilApi().ismousebuttonpressed(mbtn); }
    int releaseallmousebutton() override                         { return gbilApi().releaseallmousebutton(); }
    int movemouserelative(int x, int y) override                 { return gbilApi().movemouserelative(x, y); }
    int movemouseto(int x, int y) override                       { return gbilApi().movemouseto(x, y); }
    int getmousex() override                                     { return gbilApi().getmousex(); }
    int getmousey() override                                     { return gbilApi().getmousey(); }
    int setmouseposition(int x, int y) override                  { return gbilApi().setmouseposition(x, y); }
    int movemousewheel(int z) override                           { return gbilApi().movemousewheel(z); }

    int setpressmousebuttondelay(int mind, int maxd) override    { return gbilApi().setpressmousebuttondelay(mind, maxd); }
    int setmousemovementdelay(int mind, int maxd) override       { return gbilApi().setmousemovementdelay(mind, maxd); }
    int setmousemovementspeed(int speedvalue) override           { return gbilApi().setmousemovementspeed(speedvalue); }
};

Backend* createGbilBackend() { return new GbilBackend(); }
