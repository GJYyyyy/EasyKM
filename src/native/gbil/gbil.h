
#ifndef GBIL_H
#define GBIL_H

#define IMPORT extern "C" _declspec(dllimport) int __stdcall 
#define IMPORTchar extern "C" _declspec(dllimport) char* __stdcall 

// 打开设备（根据设备序号）
IMPORT opendevice(int index = 0);		//opendevice
// 打开设备（根据设备ID）
IMPORT opendevicebyid(int vid, int pid);	// opendevicebyid
// 打开设备（根据设备路径）
IMPORT opendevicebypath(const char *path);		// opendevicebypath
// 检查设备是否连接
IMPORT isconnected(void);		//isconnected
// 关闭设备
IMPORT closedevice(void);		//closedevice
// 修改设备速度
IMPORT setspeed(int speed);		//setspeed
// 复位设备
IMPORT resetdevice(void);		//resetdevice


// 获取设备型号
IMPORTchar getmodel(void);		//getmodel
// 获取设备序列号
IMPORTchar getserialnumber(void);		//getserialnumber
// 获取设备生产日期
IMPORTchar getproductiondate(void);		//getproductiondate
// 获取设备固件版本号
IMPORTchar getfirmwareversion(void);		//getfirmwareversion


// 按下键
IMPORT presskeybyname(const char *key);		//presskeybyname
IMPORT presskeybyvalue(int key);		//presskeybyvalue
// 释放键
IMPORT releasekeybyname(const char *key);		//releasekeybyname
IMPORT releasekeybyvalue(int key);		//releasekeybyvalue
// 按下并释放键
IMPORT pressandreleasekeybyname(const char *key);		//pressandreleasekeybyname
IMPORT pressandreleasekeybyvalue(int key);		//pressandreleasekeybyvalue
// 判断键盘按键状态
IMPORT iskeypressedbyname(const char *key);		//iskeypressedbyname
IMPORT iskeypressedbyvalue(int key);		//iskeypressedbyvalue
// 释放所有键盘按键
IMPORT releaseallkey(void);	//releaseallkey
// 输入字符串
IMPORT inputstring(const char *str);		//inputstring
// 获取大写锁定状态
IMPORT getcapslock(void);		//getcapslock
// 获取数字键盘锁定状态
IMPORT getnumlock(void);		//getnumlock
// 设置是否区分大小写
IMPORT setcasesensitive(int cs);		//setcasesensitive
// 设置按键延时
IMPORT setpresskeydelay(int mind, int maxd);		//setpresskeydelay
// 设置输入字符串间隔时间
IMPORT setinputstringintervaltime(int mind, int maxd);		//setinputstringintervaltime


// 按下鼠标键
IMPORT pressmousebutton(int mbtn);		//pressmousebutton
// 释放鼠标键
IMPORT releasemousebutton(int mbtn);		//releasemousebutton
// 按下并释放鼠标键
IMPORT pressandreleasemousebutton(int mbtn);		//pressandreleasemousebutton
// 判断鼠标按键状态
IMPORT ismousebuttonpressed(int mbtn);		//ismousebuttonpressed
// 释放所有鼠标按键
IMPORT releaseallmousebutton(void);		//releaseallmousebutton
// 相对移动鼠标
IMPORT movemouserelative(int x, int y);		//movemouserelative
// 移动鼠标到指定坐标
IMPORT movemouseto(int x, int y);		//movemouseto
// 获取鼠标当前位置
IMPORT getmousex(void);	//getmousex
IMPORT getmousey(void);	//getmousey
// 设置鼠标当前位置：单接口设备效果等同 movemouseto；多接口设备按被控端能力复位移动或瞬间绝对定位
IMPORT setmouseposition(int x, int y);		//setmouseposition
// 移动鼠标滚轮
IMPORT movemousewheel(int z);	//movemousewheel
// 设置鼠标按键延时
IMPORT setpressmousebuttondelay(int mind, int maxd);		//setpressmousebuttondelay
// 设置鼠标移动延时
IMPORT setmousemovementdelay(int mind, int maxd);		//setmousemovementdelay
// 设置鼠标移动速度
IMPORT setmousemovementspeed(int speedvalue);		//setmousemovementspeed
// 设置鼠标移动模式：1 直线（默认）、2 贝塞尔曲线、3 极速
IMPORT setmousemovementmode(int mode);		//setmousemovementmode



#endif // !GBIL_H

